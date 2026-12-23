import { describe, expect, it } from 'vitest';
import {
  CALIB_ACTION,
  CALIB_DEVICE,
  DUALSENSE_REPORT_IDS,
  STICK_CALIB_TARGET,
  CalibrationFsm,
  MockDs4Device,
  buildDualSenseCalibCommand,
  buildDualSenseNvsLockCommand,
  buildDualSenseNvsUnlockCommand,
  parseDualSenseFirmwareInfo20,
  parseDualSenseInputReport01,
  verifyGenuineDs4,
} from '../src/index.js';

describe('DualSense (0x0CE6) protocol & calibration', () => {
  it('parses USB Input Report 0x01 axes, L2/R2 triggers, and battery state', () => {
    const raw = new Uint8Array(64);
    raw[0] = 0x01; // Report ID
    raw[1] = 255;  // LX = +1.0
    raw[2] = 0;    // LY = -1.0
    raw[3] = 128;  // RX ≈ 0
    raw[4] = 128;  // RY ≈ 0
    raw[5] = 210;  // L2
    raw[6] = 95;   // R2
    raw[53] = 0x18; // Charging (1 << 4) | level 8/10 -> 80%

    const frame = parseDualSenseInputReport01(new DataView(raw.buffer), 42, true);
    expect(frame.norm.lx).toBeCloseTo(1.0, 4);
    expect(frame.norm.ly).toBeCloseTo(-1.0, 4);
    expect(frame.l2).toBe(210);
    expect(frame.r2).toBe(95);
    expect(frame.usbCharging).toBe(true);
    expect(frame.batteryPct).toBe(80);
  });

  it('parses GET 0x20 DualSense firmware info', () => {
    const buf = new Uint8Array(64);
    buf[0] = DUALSENSE_REPORT_IDS.GET_FIRM_INFO;
    const enc = new TextEncoder();
    buf.set(enc.encode('Jul  4 2025'), 1);
    buf.set(enc.encode('10:10:32'), 12);
    const view = new DataView(buf.buffer);
    view.setUint32(24, 0x00000314, true);
    view.setUint32(28, 0x00010520, true);

    const fw = parseDualSenseFirmwareInfo20(view, true);
    expect(fw.buildDate).toBe('Jul  4 2025');
    expect(fw.buildTime).toBe('10:10:32');
    expect(fw.hwVersion).toBe(0x0314);
    expect(fw.fwVersion).toBe(0x0520);
  });

  it('builds verified SET 0x82 calibration and SET 0x80 NVS commands', () => {
    expect(
      Array.from(
        buildDualSenseCalibCommand(
          CALIB_ACTION.START,
          CALIB_DEVICE.ANALOG_STICK,
          STICK_CALIB_TARGET.CENTER
        )
      )
    ).toEqual([1, 1, 1]);
    expect(Array.from(buildDualSenseNvsUnlockCommand())).toEqual([0x03, 0x02, 0x65, 0x32, 0x40, 0x0c]);
    expect(Array.from(buildDualSenseNvsLockCommand())).toEqual([0x03, 0x01]);
  });

  it('verifies genuine DualSense via GET 0x20 and runs volatile + NVS calibration via 0x82 / 0x80', async () => {
    const dev = new MockDs4Device({
      model: 'DUALSENSE',
      preset: 'STATIC_OFFSET',
      pollingRateHz: 125,
    });
    await dev.connect();

    const verification = await verifyGenuineDs4(dev);
    expect(verification.status).toBe('GENUINE_DUALSENSE');
    expect(verification.allowHardwareCalibration).toBe(true);
    expect(verification.firmware?.buildDate).toBe('Jul  4 2025');

    const fsm = new CalibrationFsm(dev, verification, {
      baselineDurationMs: 180,
      verifyDurationMs: 180,
      settleHoldMs: 50,
      settleVelocityThreshold: 0.08,
    });

    const comparison = await fsm.runCenterCalibration('QUICK_AUTO');
    expect(comparison.after.left.offsetMag).toBeLessThan(comparison.before.left.offsetMag);
    expect(fsm.getSnapshot().step).toBe('VOLATILE_READY');

    // Verify DualSense SET 0x82 was used instead of DS4 SET 0x90
    const calibReports = dev.sentReports.filter(
      (r) => r.reportId === DUALSENSE_REPORT_IDS.SET_CALIBRATION_COMMAND
    );
    expect(calibReports.length).toBeGreaterThanOrEqual(6); // START + 4x MEASURE + STOP

    await fsm.commitToNvs();
    expect(fsm.getSnapshot().step).toBe('COMMITTED');
    expect(dev.isNvsUnlocked()).toBe(false); // Re-locked immediately

    const nvsReports = dev.sentReports.filter(
      (r) => r.reportId === DUALSENSE_REPORT_IDS.SET_NVS_COMMAND
    );
    expect(nvsReports.some((r) => r.data[0] === 0x03 && r.data[1] === 0x02)).toBe(true);
    expect(nvsReports[nvsReports.length - 1].data).toEqual([0x03, 0x01]);

    await dev.disconnect();
  });
});
