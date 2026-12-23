/**
 * Sony DualShock 4 USB HID Protocol Constants & Parsers
 * Reference: dualshock-tools / Sony DS4 HID Feature Reports (0x01, 0x10, 0x90-0x93, 0xA0, 0xA3)
 */

export const SONY_VENDOR_ID = 0x054c;

export const DS4_PRODUCT_IDS = {
  DS4_V1: 0x05c4,
  DS4_V2: 0x09cc,
  DS4_USB_ADAPTER: 0x0ba0,
  DUALSENSE: 0x0ce6,
} as const;

export const DS4_REPORT_IDS = {
  INPUT_USB: 0x01,
  GET_CALIB_FLAG: 0x10,
  SET_CALIBRATION_COMMAND: 0x90,
  GET_CALIBRATION_STATE: 0x91,
  GET_CALIBRATION_RESULT: 0x92,
  GET_CALIBRATION_DATA: 0x93,
  SET_TEST_COMMAND: 0xa0,
  GET_FIRM_INFO: 0xa3,
} as const;

export const DUALSENSE_REPORT_IDS = {
  INPUT_USB: 0x01,
  GET_FIRM_INFO: 0x20,
  SET_NVS_COMMAND: 0x80,
  GET_NVS_STATUS: 0x81,
  SET_CALIBRATION_COMMAND: 0x82,
  GET_CALIBRATION_STATE: 0x83,
} as const;

export const CALIB_ACTION = {
  START: 1,
  STOP: 2,
  MEASURE: 3,
  NONE: 255,
} as const;

export const CALIB_DEVICE = {
  ANALOG_STICK: 1,
  MOTION_SENSOR: 2,
  TRIGGER_KEY: 3,
  NONE: 255,
} as const;

export const STICK_CALIB_TARGET = {
  CENTER: 1,
  MIN_MAX: 2,
  NONE: 255,
} as const;

export type CalibAction = (typeof CALIB_ACTION)[keyof typeof CALIB_ACTION];
export type CalibDevice = (typeof CALIB_DEVICE)[keyof typeof CALIB_DEVICE];
export type StickCalibTarget = (typeof STICK_CALIB_TARGET)[keyof typeof STICK_CALIB_TARGET];

export interface StickAxes {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

export interface TelemetryFrame {
  timestampMs: number;
  raw: StickAxes; // 0..255 8-bit ADC counts
  norm: StickAxes; // -1.0..+1.0 normalized
  l2: number; // 0..255
  r2: number; // 0..255
  batteryPct: number | null;
  usbCharging: boolean;
}

export interface CalibFlags {
  isGyroCalibOk: boolean;
  isAccelCalibOk: boolean;
  isStickMinMaxCalibOk: boolean;
  isStickCenterCalibOk: boolean;
  isL2CalibOk: boolean;
  isR2CalibOk: boolean;
}

export interface FirmwareInfo {
  buildDate: string;
  buildTime: string;
  hwVersion: number;
  fwVersion: number;
  rawLength: number;
}

/**
 * Normalizes an unsigned 8-bit ADC value (0..255) to [-1.0, +1.0].
 * Nominal center 127.5 maps to 0.0; 1 LSB ≈ 0.007843.
 */
export function normalizeAxis(rawByte: number): number {
  const clamped = Math.max(0, Math.min(255, rawByte));
  return (clamped - 127.5) / 127.5;
}

/**
 * Converts a normalized axis value [-1.0, +1.0] back to an 8-bit ADC byte (0..255).
 */
export function denormalizeAxis(norm: number): number {
  const clamped = Math.max(-1, Math.min(1, norm));
  return Math.round((clamped + 1) * 127.5);
}

/**
 * Parses a DS4 USB Input Report (Report ID 0x01).
 * Note: In WebHID `inputreport` events, `event.data` excludes the Report ID byte,
 * so LX is at byte offset 0. When a raw buffer includes Report ID 0x01 at byte 0,
 * pass `includesReportId = true`.
 */
export function parseInputReport01(
  data: DataView,
  timestampMs: number,
  includesReportId = false
): TelemetryFrame {
  const offset = includesReportId ? 1 : 0;
  if (data.byteLength < offset + 9) {
    throw new Error(`DS4 input report too short: ${data.byteLength} bytes`);
  }

  const lx = data.getUint8(offset + 0);
  const ly = data.getUint8(offset + 1);
  const rx = data.getUint8(offset + 2);
  const ry = data.getUint8(offset + 3);
  const l2 = data.getUint8(offset + 7);
  const r2 = data.getUint8(offset + 8);

  let batteryPct: number | null = null;
  let usbCharging = false;

  // Byte offset 29 (without Report ID) holds cable/battery nibble on DS4 USB report 0x01
  if (data.byteLength > offset + 29) {
    const statusByte = data.getUint8(offset + 29);
    usbCharging = (statusByte & 0x10) !== 0;
    const level = statusByte & 0x0f;
    // USB charging levels range 0..11 (11 = full), battery-only 0..10
    const maxLevel = usbCharging ? 11 : 10;
    batteryPct = Math.min(100, Math.round((level / maxLevel) * 100));
  }

  return {
    timestampMs,
    raw: { lx, ly, rx, ry },
    norm: {
      lx: normalizeAxis(lx),
      ly: normalizeAxis(ly),
      rx: normalizeAxis(rx),
      ry: normalizeAxis(ry),
    },
    l2,
    r2,
    batteryPct,
    usbCharging,
  };
}

/**
 * Builds the 5-byte payload for Feature Report SET 0x90 (SET_CALIBRATION_COMMAND).
 */
export function buildCalibCommand(
  action: CalibAction,
  device: CalibDevice,
  target: StickCalibTarget,
  data1 = 0,
  data2 = 0
): Uint8Array {
  return new Uint8Array([action, device, target, data1, data2]);
}

/**
 * Builds Feature Report SET 0xA0 payload to unlock permanent NVS flash writes on DS4.
 * Verified from dualshock-tools/ds4-tools: [0x0A, 0x02, 0x3E, 0x71, 0x7F, 0x89]
 */
export function buildNvsUnlockCommand(): Uint8Array {
  return new Uint8Array([0x0a, 0x02, 0x3e, 0x71, 0x7f, 0x89]);
}

/**
 * Builds Feature Report SET 0xA0 payload to re-lock NVS flash back to temporary volatile RAM mode.
 * Verified from dualshock-tools/ds4-tools: [0x0A, 0x01, 0x00]
 */
export function buildNvsLockCommand(): Uint8Array {
  return new Uint8Array([0x0a, 0x01, 0x00]);
}

export interface CalibStatusReport {
  deviceId: number;
  targetId: number;
  stateId: number;
}

/**
 * Parses GET 0x91 (GET_CALIBRATION_STATE) or GET 0x92 (GET_CALIBRATION_RESULT).
 */
export function parseCalibStatus(data: DataView, includesReportId = false): CalibStatusReport {
  const offset = includesReportId ? 1 : 0;
  if (data.byteLength < offset + 3) {
    throw new Error(`Calibration status report too short: ${data.byteLength} bytes`);
  }
  return {
    deviceId: data.getUint8(offset + 0),
    targetId: data.getUint8(offset + 1),
    stateId: data.getUint8(offset + 2),
  };
}

/**
 * Parses Feature Report GET 0x10 (GET_CALIB_FLAG).
 */
export function parseCalibFlags10(data: DataView, includesReportId = false): CalibFlags {
  const offset = includesReportId ? 1 : 0;
  if (data.byteLength < offset + 4) {
    throw new Error(`GET 0x10 calibration flags report too short: ${data.byteLength} bytes`);
  }
  const imuFlags = data.getUint8(offset + 0);
  const stickTriggerFlags = data.getUint8(offset + 2);

  return {
    isGyroCalibOk: (imuFlags & 0x01) !== 0,
    isAccelCalibOk: (imuFlags & 0x02) !== 0,
    isStickMinMaxCalibOk: (stickTriggerFlags & 0x01) !== 0,
    isStickCenterCalibOk: (stickTriggerFlags & 0x02) !== 0,
    isL2CalibOk: (stickTriggerFlags & 0x04) !== 0,
    isR2CalibOk: (stickTriggerFlags & 0x08) !== 0,
  };
}

/**
 * Parses Feature Report GET 0xA3 (GET_FIRM_INFO) for build date, time, and hardware/firmware IDs.
 */
export function parseFirmwareInfoA3(data: DataView, includesReportId = false): FirmwareInfo {
  const offset = includesReportId ? 1 : 0;
  const rawLength = data.byteLength - offset;
  if (rawLength < 48) {
    throw new Error(`GET 0xA3 firmware report too short: ${rawLength} bytes`);
  }

  const decoder = new TextDecoder('ascii');
  const bytes = new Uint8Array(data.buffer, data.byteOffset + offset, rawLength);

  const buildDate = decoder.decode(bytes.subarray(0, 16)).replace(/\0+$/, '').trim();
  const buildTime = decoder.decode(bytes.subarray(16, 32)).replace(/\0+$/, '').trim();
  const hwVersion = data.getUint16(offset + 34, true);
  const fwVersion = data.getUint16(offset + 36, true);

  return {
    buildDate,
    buildTime,
    hwVersion,
    fwVersion,
    rawLength,
  };
}

/**
 * Parses a DualSense (0x0CE6) USB Input Report (Report ID 0x01).
 * Without Report ID: bytes 0..3 = LX, LY, RX, RY; bytes 4..5 = L2, R2; byte 52 = battery status.
 */
export function parseDualSenseInputReport01(
  data: DataView,
  timestampMs: number,
  includesReportId = false
): TelemetryFrame {
  const offset = includesReportId ? 1 : 0;
  if (data.byteLength < offset + 10) {
    throw new Error(`DualSense input report too short: ${data.byteLength} bytes`);
  }

  const lx = data.getUint8(offset + 0);
  const ly = data.getUint8(offset + 1);
  const rx = data.getUint8(offset + 2);
  const ry = data.getUint8(offset + 3);
  const l2 = data.getUint8(offset + 4);
  const r2 = data.getUint8(offset + 5);

  let batteryPct: number | null = null;
  let usbCharging = false;

  // Byte offset 52 (without Report ID) holds DualSense battery nibble & charging state
  if (data.byteLength > offset + 52) {
    const statusByte = data.getUint8(offset + 52);
    const chargeState = (statusByte >> 4) & 0x0f;
    const level = Math.min(10, statusByte & 0x0f);
    usbCharging = chargeState === 1 || chargeState === 2;
    batteryPct = chargeState === 2 ? 100 : Math.min(100, Math.round((level / 10) * 100));
  }

  return {
    timestampMs,
    raw: { lx, ly, rx, ry },
    norm: {
      lx: normalizeAxis(lx),
      ly: normalizeAxis(ly),
      rx: normalizeAxis(rx),
      ry: normalizeAxis(ry),
    },
    l2,
    r2,
    batteryPct,
    usbCharging,
  };
}

/**
 * Builds the payload for DualSense Feature Report SET 0x82 (stick calibration).
 * Verified from dualshock-tools/ds4-tools (ds5-calibration-tool.py): [action, deviceId, targetId].
 */
export function buildDualSenseCalibCommand(
  action: CalibAction,
  device: CalibDevice,
  target: StickCalibTarget
): Uint8Array {
  return new Uint8Array([action, device, target]);
}

/**
 * Builds DualSense Feature Report SET 0x80 payload to unlock permanent NVS flash writes.
 * Verified from dualshock-tools/ds4-tools: [0x03, 0x02, 0x65, 0x32, 0x40, 0x0C]
 */
export function buildDualSenseNvsUnlockCommand(): Uint8Array {
  return new Uint8Array([0x03, 0x02, 0x65, 0x32, 0x40, 0x0c]);
}

/**
 * Builds DualSense Feature Report SET 0x80 payload to lock NVS flash back to volatile RAM mode.
 * Verified from dualshock-tools/ds4-tools: [0x03, 0x01]
 */
export function buildDualSenseNvsLockCommand(): Uint8Array {
  return new Uint8Array([0x03, 0x01]);
}

/**
 * Parses DualSense Feature Report GET 0x20 (firmware build date, time, hw/fw info).
 * Layout (without Report ID): build_date[11] at 0..11, build_time[8] at 11..19,
 * fw_type uint16 at 19, sw_series uint16 at 21, hardware_info uint32 at 23, main_fw_version uint32 at 27.
 */
export function parseDualSenseFirmwareInfo20(
  data: DataView,
  includesReportId = false
): FirmwareInfo {
  const offset = includesReportId ? 1 : 0;
  const rawLength = data.byteLength - offset;
  if (rawLength < 31) {
    throw new Error(`GET 0x20 DualSense firmware report too short: ${rawLength} bytes`);
  }

  const decoder = new TextDecoder('ascii');
  const bytes = new Uint8Array(data.buffer, data.byteOffset + offset, rawLength);

  const buildDate = decoder.decode(bytes.subarray(0, 11)).replace(/\0+$/, '').trim();
  const buildTime = decoder.decode(bytes.subarray(11, 19)).replace(/\0+$/, '').trim();
  const hwVersion = data.getUint32(offset + 23, true) & 0xffff;
  const fwVersion = data.getUint32(offset + 27, true) & 0xffff;

  return {
    buildDate,
    buildTime,
    hwVersion,
    fwVersion,
    rawLength,
  };
}

export function formatHexId(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}
