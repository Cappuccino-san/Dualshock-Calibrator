import {
  DS4_PRODUCT_IDS,
  DS4_REPORT_IDS,
  SONY_VENDOR_ID,
  parseDualSenseInputReport01,
  parseInputReport01,
  type TelemetryFrame,
} from './ds4Protocol.js';

export type ControllerModel = 'DS4_V1' | 'DS4_V2' | 'DUALSENSE' | 'UNKNOWN';

export interface DeviceInfo {
  vendorId: number;
  productId: number;
  productName: string;
  model: ControllerModel;
  transport: 'webhid' | 'mock';
  isConnected: boolean;
}

export type InputFrameListener = (frame: TelemetryFrame) => void;
export type DisconnectListener = () => void;

/**
 * Transport-agnostic PlayStation (DS4 / DualSense) HID interface.
 * Implemented by WebHidDs4Device (real USB hardware) and MockDs4Device (unit tests & simulator).
 */
export interface IDS4Device {
  connect(): Promise<DeviceInfo>;
  disconnect(): Promise<void>;
  getDeviceInfo(): DeviceInfo | null;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
  onInputFrame(listener: InputFrameListener): () => void;
  onDisconnect(listener: DisconnectListener): () => void;
}

export function identifyModel(vendorId: number, productId: number): ControllerModel {
  if (vendorId !== SONY_VENDOR_ID) return 'UNKNOWN';
  if (productId === DS4_PRODUCT_IDS.DS4_V1) return 'DS4_V1';
  if (productId === DS4_PRODUCT_IDS.DS4_V2) return 'DS4_V2';
  if (productId === DS4_PRODUCT_IDS.DUALSENSE) return 'DUALSENSE';
  return 'UNKNOWN';
}

export function isWebHidSupported(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator && navigator.hid !== undefined;
}

/**
 * Browser WebHID driver for official Sony DualShock 4 & DualSense controllers over USB.
 */
export class WebHidDs4Device implements IDS4Device {
  private device: HIDDevice | null = null;
  private readonly autoReconnectOnly: boolean;
  private frameListeners = new Set<InputFrameListener>();
  private disconnectListeners = new Set<DisconnectListener>();

  constructor(options?: { autoReconnectOnly?: boolean }) {
    this.autoReconnectOnly = Boolean(options?.autoReconnectOnly);
  }

  private handleInputReport = (event: HIDInputReportEvent): void => {
    if (event.reportId !== DS4_REPORT_IDS.INPUT_USB) return;
    try {
      const isDualSense = this.device?.productId === DS4_PRODUCT_IDS.DUALSENSE;
      const frame = isDualSense
        ? parseDualSenseInputReport01(event.data, performance.now(), false)
        : parseInputReport01(event.data, performance.now(), false);
      for (const listener of this.frameListeners) {
        listener(frame);
      }
    } catch {
      // Ignore malformed transient frames
    }
  };

  private handleHidDisconnect = (event: HIDConnectionEvent): void => {
    if (this.device && event.device === this.device) {
      this.cleanup();
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  };

  async connect(): Promise<DeviceInfo> {
    if (!isWebHidSupported()) {
      throw new Error(
        'WebHID is not supported in this browser. Please use desktop Chrome, Edge, or Opera over USB.'
      );
    }

    let selected: HIDDevice | undefined;
    if (this.autoReconnectOnly) {
      const paired = await navigator.hid.getDevices();
      selected = paired.find(
        (d) =>
          d.vendorId === SONY_VENDOR_ID &&
          (d.productId === DS4_PRODUCT_IDS.DS4_V1 ||
            d.productId === DS4_PRODUCT_IDS.DS4_V2 ||
            d.productId === DS4_PRODUCT_IDS.DUALSENSE)
      );
      if (!selected) {
        throw new Error('No previously paired DualShock 4 or DualSense detected.');
      }
    } else {
      const devices = await navigator.hid.requestDevice({
        filters: [
          { vendorId: SONY_VENDOR_ID, productId: DS4_PRODUCT_IDS.DS4_V1 },
          { vendorId: SONY_VENDOR_ID, productId: DS4_PRODUCT_IDS.DS4_V2 },
          { vendorId: SONY_VENDOR_ID, productId: DS4_PRODUCT_IDS.DUALSENSE },
        ],
      });
      if (devices.length === 0) {
        throw new Error('No DualShock 4 or DualSense controller selected.');
      }
      selected = devices[0];
    }

    if (!selected.opened) {
      await selected.open();
    }

    this.device = selected;
    this.device.addEventListener('inputreport', this.handleInputReport);
    navigator.hid.addEventListener('disconnect', this.handleHidDisconnect);

    const info = this.getDeviceInfo();
    if (!info) {
      throw new Error('Failed to read controller device info after opening.');
    }
    return info;
  }

  async disconnect(): Promise<void> {
    if (this.device) {
      const dev = this.device;
      this.cleanup();
      if (dev.opened) {
        await dev.close();
      }
    }
  }

  private cleanup(): void {
    if (this.device) {
      this.device.removeEventListener('inputreport', this.handleInputReport);
      this.device = null;
    }
    if (isWebHidSupported()) {
      navigator.hid.removeEventListener('disconnect', this.handleHidDisconnect);
    }
  }

  getDeviceInfo(): DeviceInfo | null {
    if (!this.device) return null;
    const model = identifyModel(this.device.vendorId, this.device.productId);
    const defaultName = model === 'DUALSENSE' ? 'Sony DualSense' : 'Sony DualShock 4';
    return {
      vendorId: this.device.vendorId,
      productId: this.device.productId,
      productName: this.device.productName || defaultName,
      model,
      transport: 'webhid',
      isConnected: this.device.opened,
    };
  }

  private getFeatureReportByteLength(reportId: number): number | null {
    if (!this.device) return null;
    for (const col of this.device.collections) {
      if (!col.featureReports) continue;
      for (const rep of col.featureReports) {
        if (rep.reportId === reportId && rep.items) {
          let totalBits = 0;
          for (const item of rep.items) {
            totalBits += (item.reportSize ?? 0) * (item.reportCount ?? 0);
          }
          if (totalBits > 0) {
            return Math.ceil(totalBits / 8);
          }
        }
      }
    }
    return null;
  }

  async sendFeatureReport(reportId: number, data: Uint8Array): Promise<void> {
    if (!this.device || !this.device.opened) {
      throw new Error('Controller is not connected.');
    }

    // Windows HID driver requires exact descriptor byte length for Feature Reports.
    // Automatically zero-pad (or slice) payload to match the device's declared report size.
    const expectedLen = this.getFeatureReportByteLength(reportId);
    let payload = data;
    if (expectedLen !== null && expectedLen !== data.byteLength) {
      const sized = new Uint8Array(expectedLen);
      sized.set(data.subarray(0, Math.min(data.byteLength, expectedLen)));
      payload = sized;
    }

    try {
      await this.device.sendFeatureReport(reportId, payload as BufferSource);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Failed to write HID feature report 0x${reportId.toString(16).toUpperCase()} ` +
          `(len=${payload.byteLength}, expected=${expectedLen ?? 'unknown'}): ${detail}`
      );
    }
  }

  async receiveFeatureReport(reportId: number): Promise<DataView> {
    if (!this.device || !this.device.opened) {
      throw new Error('Controller is not connected.');
    }
    return this.device.receiveFeatureReport(reportId);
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
}
