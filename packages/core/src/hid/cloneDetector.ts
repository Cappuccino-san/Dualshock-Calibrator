import {
  DS4_PRODUCT_IDS,
  DS4_REPORT_IDS,
  DUALSENSE_REPORT_IDS,
  SONY_VENDOR_ID,
  parseCalibFlags10,
  parseDualSenseFirmwareInfo20,
  parseFirmwareInfoA3,
  type CalibFlags,
  type FirmwareInfo,
} from './ds4Protocol.js';
import type { IDS4Device } from './ds4Device.js';

export type AuthenticityStatus =
  | 'GENUINE_DS4_V1'
  | 'GENUINE_DS4_V2'
  | 'GENUINE_DUALSENSE'
  | 'UNSUPPORTED_MODEL'
  | 'POSSIBLE_CLONE';

export interface HardwareVerificationResult {
  status: AuthenticityStatus;
  allowHardwareCalibration: boolean;
  firmware: FirmwareInfo | null;
  calibFlags: CalibFlags | null;
  reason: string;
}

/**
 * Verifies whether the connected controller is an authentic Sony DualShock 4 (v1/v2)
 * or Sony DualSense (0x0CE6) capable of safely executing HID calibration feature reports.
 * Clones or unsupported pads are locked into read-only diagnostic mode.
 */
export async function verifyGenuineDs4(device: IDS4Device): Promise<HardwareVerificationResult> {
  const info = device.getDeviceInfo();
  if (!info || !info.isConnected) {
    return {
      status: 'UNSUPPORTED_MODEL',
      allowHardwareCalibration: false,
      firmware: null,
      calibFlags: null,
      reason: 'No controller connected.',
    };
  }

  if (info.vendorId !== SONY_VENDOR_ID) {
    return {
      status: 'POSSIBLE_CLONE',
      allowHardwareCalibration: false,
      firmware: null,
      calibFlags: null,
      reason: 'Non-Sony Vendor ID detected. Hardware calibration disabled for safety.',
    };
  }

  const isDs4 =
    info.productId === DS4_PRODUCT_IDS.DS4_V1 || info.productId === DS4_PRODUCT_IDS.DS4_V2;
  const isDualSense = info.productId === DS4_PRODUCT_IDS.DUALSENSE;

  if (!isDs4 && !isDualSense) {
    return {
      status: 'UNSUPPORTED_MODEL',
      allowHardwareCalibration: false,
      firmware: null,
      calibFlags: null,
      reason: 'Model is not a DualShock 4 (v1/v2) or DualSense (0x0CE6). Hardware calibration disabled.',
    };
  }

  let firmware: FirmwareInfo | null = null;
  let calibFlags: CalibFlags | null = null;

  if (isDualSense) {
    try {
      const fwReport = await device.receiveFeatureReport(DUALSENSE_REPORT_IDS.GET_FIRM_INFO);
      const fwHasReportId =
        fwReport.byteLength >= 32 && fwReport.getUint8(0) === DUALSENSE_REPORT_IDS.GET_FIRM_INFO;
      firmware = parseDualSenseFirmwareInfo20(fwReport, fwHasReportId);
    } catch {
      return {
        status: 'POSSIBLE_CLONE',
        allowHardwareCalibration: false,
        firmware: null,
        calibFlags: null,
        reason:
          'Controller did not respond to Sony DualSense firmware query (GET 0x20). Likely a third-party clone; NVS writes locked.',
      };
    }

    if (!firmware.buildDate || firmware.buildDate.length < 4) {
      return {
        status: 'POSSIBLE_CLONE',
        allowHardwareCalibration: false,
        firmware,
        calibFlags: null,
        reason: 'Missing Sony firmware build signature in GET 0x20. NVS writes locked.',
      };
    }

    return {
      status: 'GENUINE_DUALSENSE',
      allowHardwareCalibration: true,
      firmware,
      calibFlags: null,
      reason: `Verified authentic Sony DualSense (${firmware.buildDate}).`,
    };
  }

  try {
    const fwReport = await device.receiveFeatureReport(DS4_REPORT_IDS.GET_FIRM_INFO);
    // WebHID receiveFeatureReport includes Report ID in byte 0 on some platforms;
    // detect automatically if byte 0 equals 0xA3 and byteLength >= 49.
    const fwHasReportId =
      fwReport.byteLength >= 49 && fwReport.getUint8(0) === DS4_REPORT_IDS.GET_FIRM_INFO;
    firmware = parseFirmwareInfoA3(fwReport, fwHasReportId);
  } catch {
    return {
      status: 'POSSIBLE_CLONE',
      allowHardwareCalibration: false,
      firmware: null,
      calibFlags: null,
      reason:
        'Controller did not respond to Sony firmware query (GET 0xA3). Likely a third-party clone; NVS writes locked.',
    };
  }

  // Genuine Sony DS4 build dates contain ASCII month/year strings (e.g. "Sep 21 2018")
  if (!firmware.buildDate || firmware.buildDate.length < 4) {
    return {
      status: 'POSSIBLE_CLONE',
      allowHardwareCalibration: false,
      firmware,
      calibFlags: null,
      reason: 'Missing Sony firmware build signature in GET 0xA3. NVS writes locked.',
    };
  }

  try {
    const flagReport = await device.receiveFeatureReport(DS4_REPORT_IDS.GET_CALIB_FLAG);
    const flagHasReportId =
      flagReport.byteLength >= 5 && flagReport.getUint8(0) === DS4_REPORT_IDS.GET_CALIB_FLAG;
    calibFlags = parseCalibFlags10(flagReport, flagHasReportId);
  } catch {
    // Non-fatal: some early DS4 v1 firmware revisions behave inconsistently on 0x10
    calibFlags = null;
  }

  const status: AuthenticityStatus =
    info.productId === DS4_PRODUCT_IDS.DS4_V1 ? 'GENUINE_DS4_V1' : 'GENUINE_DS4_V2';

  return {
    status,
    allowHardwareCalibration: true,
    firmware,
    calibFlags,
    reason: `Verified authentic Sony ${status === 'GENUINE_DS4_V1' ? 'DualShock 4 v1' : 'DualShock 4 v2'} (${firmware.buildDate}).`,
  };
}

export const verifyGenuineController = verifyGenuineDs4;
