import type { DeadzoneRecommendation, MarginPreset } from '../ai/deadzoneOptimizer.js';
import type { DriftClassification } from '../ai/driftClassifier.js';
import type { StickFeatures } from '../ai/featureExtractor.js';
import type { CalibrationComparison } from '../hid/calibrationFsm.js';
import type { HardwareVerificationResult } from '../hid/cloneDetector.js';
import type { DeviceInfo } from '../hid/ds4Device.js';

export interface DiagnosticSessionSnapshot {
  schemaVersion: '1.0.0';
  capturedAtIso: string;
  preset: MarginPreset;
  controller: {
    productName: string;
    model: string;
    vendorId: number;
    productId: number;
    transport: 'webhid' | 'mock';
    genuineVerified: boolean;
    firmwareBuildDate: string | null;
  };
  sticks: {
    left: {
      features: StickFeatures;
      classification: DriftClassification;
      deadzone: DeadzoneRecommendation;
    };
    right: {
      features: StickFeatures;
      classification: DriftClassification;
      deadzone: DeadzoneRecommendation;
    };
  };
  calibrationComparison: CalibrationComparison | null;
}

export function buildDiagnosticSnapshot(params: {
  deviceInfo: DeviceInfo;
  verification: HardwareVerificationResult | null;
  preset: MarginPreset;
  left: DiagnosticSessionSnapshot['sticks']['left'];
  right: DiagnosticSessionSnapshot['sticks']['right'];
  calibrationComparison: CalibrationComparison | null;
}): DiagnosticSessionSnapshot {
  return {
    schemaVersion: '1.0.0',
    capturedAtIso: new Date().toISOString(),
    preset: params.preset,
    controller: {
      productName: params.deviceInfo.productName,
      model: params.deviceInfo.model,
      vendorId: params.deviceInfo.vendorId,
      productId: params.deviceInfo.productId,
      transport: params.deviceInfo.transport,
      genuineVerified: Boolean(params.verification?.allowHardwareCalibration),
      firmwareBuildDate: params.verification?.firmware?.buildDate ?? null,
    },
    sticks: {
      left: params.left,
      right: params.right,
    },
    calibrationComparison: params.calibrationComparison,
  };
}

/**
 * Generates a concise, copyable Steam Input deadzone configuration guide.
 */
export function buildSteamInputGuide(
  leftDz: DeadzoneRecommendation,
  rightDz: DeadzoneRecommendation
): string {
  return [
    `Steam Input Calibration Guide (Preset: ${leftDz.preset.toUpperCase()})`,
    `--------------------------------------------------`,
    `Path: Steam Settings → Controller → Calibration & Advanced Settings → Joysticks`,
    ``,
    `Left Stick (L3):`,
    `  • Inner Deadzone: ${(leftDz.radial * 100).toFixed(1)}% (${leftDz.steamUnitsRadial} / 32767)`,
    `  • Asymmetric X/Y: X=${(leftDz.ellipticalX * 100).toFixed(1)}%, Y=${(leftDz.ellipticalY * 100).toFixed(1)}%`,
    `  • Response Curve: ${leftDz.curveGamma > 1.05 ? 'Relaxed / Wide' : 'Linear'} (γ=${leftDz.curveGamma.toFixed(2)})`,
    ``,
    `Right Stick (R3):`,
    `  • Inner Deadzone: ${(rightDz.radial * 100).toFixed(1)}% (${rightDz.steamUnitsRadial} / 32767)`,
    `  • Asymmetric X/Y: X=${(rightDz.ellipticalX * 100).toFixed(1)}%, Y=${(rightDz.ellipticalY * 100).toFixed(1)}%`,
    `  • Response Curve: ${rightDz.curveGamma > 1.05 ? 'Relaxed / Wide' : 'Linear'} (γ=${rightDz.curveGamma.toFixed(2)})`,
  ].join('\n');
}
