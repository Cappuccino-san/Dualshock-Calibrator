import {
  CALIB_ACTION,
  CALIB_DEVICE,
  DS4_PRODUCT_IDS,
  DS4_REPORT_IDS,
  DUALSENSE_REPORT_IDS,
  SONY_VENDOR_ID,
  STICK_CALIB_TARGET,
  denormalizeAxis,
  parseDualSenseInputReport01,
  parseInputReport01,
  type TelemetryFrame,
} from '../hid/ds4Protocol.js';
import type {
  DeviceInfo,
  DisconnectListener,
  IDS4Device,
  InputFrameListener,
} from '../hid/ds4Device.js';

export type MockDriftPreset =
  | 'HEALTHY'
  | 'STATIC_OFFSET'
  | 'SPRING_HYSTERESIS'
  | 'POTENTIOMETER_JITTER'
  | 'SEVERE_FAULT';

export interface MockDs4Options {
  preset?: MockDriftPreset;
  pollingRateHz?: number;
  simulateClone?: boolean;
  batteryPct?: number;
  model?: 'DS4_V2' | 'DUALSENSE';
}

interface StickDriftModel {
  baseOffsetX: number;
  baseOffsetY: number;
  jitterStd: number;
  hysteresisAmp: number;
  spikeProb: number;
  spikeAmp: number;
}

const PRESET_MODELS: Record<MockDriftPreset, { left: StickDriftModel; right: StickDriftModel }> = {
  HEALTHY: {
    left: { baseOffsetX: 0.008, baseOffsetY: -0.006, jitterStd: 0.003, hysteresisAmp: 0.005, spikeProb: 0, spikeAmp: 0 },
    right: { baseOffsetX: -0.005, baseOffsetY: 0.007, jitterStd: 0.003, hysteresisAmp: 0.005, spikeProb: 0, spikeAmp: 0 },
  },
  STATIC_OFFSET: {
    left: { baseOffsetX: 0.082, baseOffsetY: -0.054, jitterStd: 0.004, hysteresisAmp: 0.008, spikeProb: 0, spikeAmp: 0 },
    right: { baseOffsetX: -0.038, baseOffsetY: 0.022, jitterStd: 0.004, hysteresisAmp: 0.006, spikeProb: 0, spikeAmp: 0 },
  },
  SPRING_HYSTERESIS: {
    left: { baseOffsetX: 0.025, baseOffsetY: -0.018, jitterStd: 0.006, hysteresisAmp: 0.055, spikeProb: 0, spikeAmp: 0 },
    right: { baseOffsetX: -0.015, baseOffsetY: 0.012, jitterStd: 0.005, hysteresisAmp: 0.032, spikeProb: 0, spikeAmp: 0 },
  },
  POTENTIOMETER_JITTER: {
    left: { baseOffsetX: 0.045, baseOffsetY: 0.031, jitterStd: 0.024, hysteresisAmp: 0.02, spikeProb: 0.03, spikeAmp: 0.09 },
    right: { baseOffsetX: -0.012, baseOffsetY: 0.015, jitterStd: 0.006, hysteresisAmp: 0.008, spikeProb: 0.005, spikeAmp: 0.04 },
  },
  SEVERE_FAULT: {
    left: { baseOffsetX: -0.14, baseOffsetY: 0.11, jitterStd: 0.045, hysteresisAmp: 0.07, spikeProb: 0.08, spikeAmp: 0.35 },
    right: { baseOffsetX: 0.05, baseOffsetY: -0.04, jitterStd: 0.018, hysteresisAmp: 0.025, spikeProb: 0.02, spikeAmp: 0.12 },
  },
};

function gaussianRandom(): number {
  const u1 = Math.max(1e-7, Math.random());
  const u2 = Math.random();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Virtual DualShock 4 HID Simulator.
 * Streams realistic 250 Hz 0x01 reports and handles Sony 0xA3 / 0x10 / 0x90 / 0xA0 feature reports
 * so the UI, calibration FSM, and AI engine can be tested safely without touching real hardware.
 */
export class MockDs4Device implements IDS4Device {
  private preset: MockDriftPreset;
  private pollingRateHz: number;
  private simulateClone: boolean;
  private batteryPct: number;
  private model: 'DS4_V2' | 'DUALSENSE';
  private connected = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  private frameListeners = new Set<InputFrameListener>();
  private disconnectListeners = new Set<DisconnectListener>();

  // Simulated RAM calibration trim vs. persisted NVS flash trim
  private ramTrim = { lx: 0, ly: 0, rx: 0, ry: 0 };
  private nvsTrim = { lx: 0, ly: 0, rx: 0, ry: 0 };
  private nvsUnlocked = false;

  private calibActive = false;
  private calibTarget: number = STICK_CALIB_TARGET.NONE;
  private calibSamples: Array<{ lx: number; ly: number; rx: number; ry: number }> = [];

  // Optional automated circular sweep or corner flick simulation
  private sweepRemainingFrames = 0;
  private sweepAngle = 0;
  private flickRemainingFrames = 0;
  private flickTarget = { x: 0, y: 0 };
  private lastTickMs = 0;

  // Audit log of sent feature reports for unit tests
  public readonly sentReports: Array<{ reportId: number; data: number[] }> = [];

  constructor(options: MockDs4Options = {}) {
    this.preset = options.preset ?? 'STATIC_OFFSET';
    this.pollingRateHz = options.pollingRateHz ?? 250;
    this.simulateClone = options.simulateClone ?? false;
    this.batteryPct = options.batteryPct ?? 85;
    this.model = options.model ?? 'DS4_V2';
  }

  setPreset(preset: MockDriftPreset): void {
    this.preset = preset;
    this.ramTrim = { lx: 0, ly: 0, rx: 0, ry: 0 };
    this.nvsTrim = { lx: 0, ly: 0, rx: 0, ry: 0 };
  }

  getPreset(): MockDriftPreset {
    return this.preset;
  }

  isNvsUnlocked(): boolean {
    return this.nvsUnlocked;
  }

  /**
   * Triggers a simulated circular bezel sweep on both sticks to test circularity UI.
   */
  triggerMockCircularSweep(durationMs = 3000): void {
    this.sweepRemainingFrames = Math.round((durationMs / 1000) * this.pollingRateHz);
    this.sweepAngle = 0;
  }

  /**
   * Triggers a brief stick flick toward (x, y) and then releases back to center.
   */
  triggerMockFlick(x: number, y: number, durationMs = 220): void {
    this.flickTarget = { x, y };
    this.flickRemainingFrames = Math.round((durationMs / 1000) * this.pollingRateHz);
  }

  async connect(): Promise<DeviceInfo> {
    this.connected = true;
    // On power-on/connect, controller copies NVS flash into RAM flash-mirror
    this.ramTrim = { ...this.nvsTrim };
    this.nvsUnlocked = false;
    this.lastTickMs = Date.now();
    const intervalMs = Math.max(4, Math.round(1000 / this.pollingRateHz));

    this.timer = setInterval(() => {
      if (!this.connected) return;
      const frame = this.generateFrame();
      for (const listener of this.frameListeners) {
        listener(frame);
      }
    }, intervalMs);

    return this.getDeviceInfo()!;
  }

  async disconnect(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const wasConnected = this.connected;
    this.connected = false;
    // Volatile RAM trim is discarded on power-off; nvsTrim survives
    this.ramTrim = { ...this.nvsTrim };
    this.nvsUnlocked = false;
    if (wasConnected) {
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  }

  getDeviceInfo(): DeviceInfo | null {
    if (!this.connected) return null;
    const isDualSense = this.model === 'DUALSENSE';
    return {
      vendorId: this.simulateClone ? 0x1234 : SONY_VENDOR_ID,
      productId: isDualSense ? DS4_PRODUCT_IDS.DUALSENSE : DS4_PRODUCT_IDS.DS4_V2,
      productName: this.simulateClone
        ? 'Generic Third-Party Gamepad (Mock Clone)'
        : isDualSense
          ? `Sony DualSense (Mock: ${this.preset})`
          : `Sony DualShock 4 v2 (Mock: ${this.preset})`,
      model: this.simulateClone ? 'UNKNOWN' : this.model,
      transport: 'mock',
      isConnected: this.connected,
    };
  }

  async sendFeatureReport(reportId: number, data: Uint8Array): Promise<void> {
    if (!this.connected) throw new Error('Mock controller not connected');
    if (this.simulateClone) throw new Error('Clone controller rejected SET feature report');

    this.sentReports.push({ reportId, data: Array.from(data) });

    // Handle DS4 SET 0xA0 NVS Unlock / Lock
    if (reportId === DS4_REPORT_IDS.SET_TEST_COMMAND && data.length >= 3) {
      if (
        data[0] === 0x0a &&
        data[1] === 0x02 &&
        data[2] === 0x3e &&
        data[3] === 0x71 &&
        data[4] === 0x7f &&
        data[5] === 0x89
      ) {
        this.nvsUnlocked = true;
        this.nvsTrim = { ...this.ramTrim };
      } else if (data[0] === 0x0a && data[1] === 0x01 && data[2] === 0x00) {
        this.nvsUnlocked = false;
      }
      return;
    }

    // Handle DualSense SET 0x80 NVS Unlock / Lock
    if (reportId === DUALSENSE_REPORT_IDS.SET_NVS_COMMAND && data.length >= 2) {
      if (
        data.length >= 6 &&
        data[0] === 0x03 &&
        data[1] === 0x02 &&
        data[2] === 0x65 &&
        data[3] === 0x32 &&
        data[4] === 0x40 &&
        data[5] === 0x0c
      ) {
        this.nvsUnlocked = true;
        this.nvsTrim = { ...this.ramTrim };
      } else if (data[0] === 0x03 && data[1] === 0x01) {
        this.nvsUnlocked = false;
      }
      return;
    }

    // Handle DS4 SET 0x90 or DualSense SET 0x82 Calibration Commands
    if (
      (reportId === DS4_REPORT_IDS.SET_CALIBRATION_COMMAND ||
        reportId === DUALSENSE_REPORT_IDS.SET_CALIBRATION_COMMAND) &&
      data.length >= 3
    ) {
      const [action, device, target] = data;
      if (device === CALIB_DEVICE.ANALOG_STICK) {
        if (action === CALIB_ACTION.START) {
          this.calibActive = true;
          this.calibTarget = target;
          this.calibSamples = [];
        } else if (
          action === CALIB_ACTION.MEASURE &&
          this.calibActive &&
          this.calibTarget === STICK_CALIB_TARGET.CENTER
        ) {
          this.calibSamples.push(this.sampleRawStickPositions());
        } else if (action === CALIB_ACTION.STOP && this.calibActive) {
          if (this.calibTarget === STICK_CALIB_TARGET.CENTER && this.calibSamples.length > 0) {
            const avg = this.calibSamples.reduce(
              (acc, s) => ({
                lx: acc.lx + s.lx / this.calibSamples.length,
                ly: acc.ly + s.ly / this.calibSamples.length,
                rx: acc.rx + s.rx / this.calibSamples.length,
                ry: acc.ry + s.ry / this.calibSamples.length,
              }),
              { lx: 0, ly: 0, rx: 0, ry: 0 }
            );
            this.ramTrim = {
              lx: -avg.lx,
              ly: -avg.ly,
              rx: -avg.rx,
              ry: -avg.ry,
            };
            if (this.nvsUnlocked) {
              this.nvsTrim = { ...this.ramTrim };
            }
          }
          this.calibActive = false;
          this.calibTarget = STICK_CALIB_TARGET.NONE;
        }
      }
    }
  }

  async receiveFeatureReport(reportId: number): Promise<DataView> {
    if (!this.connected) throw new Error('Mock controller not connected');
    if (this.simulateClone) throw new Error('Clone controller does not support Sony feature reports');

    if (reportId === DS4_REPORT_IDS.GET_FIRM_INFO) {
      const buf = new Uint8Array(49);
      buf[0] = DS4_REPORT_IDS.GET_FIRM_INFO;
      const enc = new TextEncoder();
      buf.set(enc.encode('Sep 21 2018'), 1);
      buf.set(enc.encode('04:50:51'), 17);
      const view = new DataView(buf.buffer);
      view.setUint16(35, 0x0500, true);
      view.setUint16(37, 0x0100, true);
      return view;
    }

    if (reportId === DUALSENSE_REPORT_IDS.GET_FIRM_INFO) {
      const buf = new Uint8Array(64);
      buf[0] = DUALSENSE_REPORT_IDS.GET_FIRM_INFO;
      const enc = new TextEncoder();
      buf.set(enc.encode('Jul  4 2025'), 1);
      buf.set(enc.encode('10:10:32'), 12);
      const view = new DataView(buf.buffer);
      view.setUint16(20, 0x0002, true);
      view.setUint32(24, 0x00000314, true);
      view.setUint32(28, 0x00010520, true);
      return view;
    }

    if (reportId === DS4_REPORT_IDS.GET_CALIB_FLAG) {
      const buf = new Uint8Array([DS4_REPORT_IDS.GET_CALIB_FLAG, 0x03, 0x00, 0x03, 0x00]);
      return new DataView(buf.buffer);
    }

    if (
      reportId === DS4_REPORT_IDS.GET_CALIBRATION_STATE ||
      reportId === DS4_REPORT_IDS.GET_CALIBRATION_RESULT ||
      reportId === DUALSENSE_REPORT_IDS.GET_CALIBRATION_STATE
    ) {
      const buf = new Uint8Array([
        reportId,
        CALIB_DEVICE.ANALOG_STICK,
        this.calibTarget === STICK_CALIB_TARGET.NONE
          ? STICK_CALIB_TARGET.CENTER
          : this.calibTarget,
        0x01,
        0xff,
      ]);
      return new DataView(buf.buffer);
    }

    return new DataView(new Uint8Array(8).buffer);
  }

  onInputFrame(listener: InputFrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  onDisconnect(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  private sampleRawStickPositions(): { lx: number; ly: number; rx: number; ry: number } {
    const model = PRESET_MODELS[this.preset];
    const t = Date.now() / 1000;

    const evalStick = (m: StickDriftModel, phase: number) => {
      const hystX = Math.sin(t * 0.7 + phase) * m.hysteresisAmp;
      const hystY = Math.cos(t * 0.55 + phase) * m.hysteresisAmp;
      const jitterX = gaussianRandom() * m.jitterStd;
      const jitterY = gaussianRandom() * m.jitterStd;
      const spikeX = Math.random() < m.spikeProb ? (Math.random() * 2 - 1) * m.spikeAmp : 0;
      const spikeY = Math.random() < m.spikeProb ? (Math.random() * 2 - 1) * m.spikeAmp : 0;

      return {
        x: m.baseOffsetX + hystX + jitterX + spikeX,
        y: m.baseOffsetY + hystY + jitterY + spikeY,
      };
    };

    const left = evalStick(model.left, 0);
    const right = evalStick(model.right, 1.7);
    return { lx: left.x, ly: left.y, rx: right.x, ry: right.y };
  }

  private generateFrame(): TelemetryFrame {
    let lx: number;
    let ly: number;
    let rx: number;
    let ry: number;

    if (this.sweepRemainingFrames > 0) {
      this.sweepRemainingFrames--;
      this.sweepAngle += (Math.PI * 4) / (3 * this.pollingRateHz);
      const overshoot = 1.0 + 0.08 * Math.abs(Math.sin(2 * this.sweepAngle));
      lx = Math.max(-1, Math.min(1, Math.cos(this.sweepAngle) * overshoot));
      ly = Math.max(-1, Math.min(1, Math.sin(this.sweepAngle) * overshoot));
      rx = Math.max(-1, Math.min(1, Math.cos(-this.sweepAngle) * (overshoot - 0.015)));
      ry = Math.max(-1, Math.min(1, Math.sin(-this.sweepAngle) * (overshoot - 0.015)));
    } else if (this.flickRemainingFrames > 0) {
      this.flickRemainingFrames--;
      lx = this.flickTarget.x;
      ly = this.flickTarget.y;
      rx = this.flickTarget.x;
      ry = this.flickTarget.y;
    } else {
      const raw = this.sampleRawStickPositions();
      lx = raw.lx + this.ramTrim.lx;
      ly = raw.ly + this.ramTrim.ly;
      rx = raw.rx + this.ramTrim.rx;
      ry = raw.ry + this.ramTrim.ry;
    }

    const reportBytes = new Uint8Array(63);
    reportBytes[0] = denormalizeAxis(lx);
    reportBytes[1] = denormalizeAxis(ly);
    reportBytes[2] = denormalizeAxis(rx);
    reportBytes[3] = denormalizeAxis(ry);

    this.lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (this.model === 'DUALSENSE') {
      const levelNibble = Math.min(10, Math.round((this.batteryPct / 100) * 10));
      reportBytes[52] = 0x10 | levelNibble;
      return parseDualSenseInputReport01(new DataView(reportBytes.buffer), this.lastTickMs, false);
    }

    const levelNibble = Math.min(11, Math.round((this.batteryPct / 100) * 11));
    reportBytes[29] = 0x10 | levelNibble;
    return parseInputReport01(new DataView(reportBytes.buffer), this.lastTickMs, false);
  }
}
