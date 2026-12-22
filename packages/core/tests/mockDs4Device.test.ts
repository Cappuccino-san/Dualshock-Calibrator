import { describe, expect, it } from 'vitest';
import {
  CALIB_ACTION,
  CALIB_DEVICE,
  DS4_REPORT_IDS,
  MockDs4Device,
  STICK_CALIB_TARGET,
  TelemetryRingBuffer,
  buildCalibCommand,
  verifyGenuineDs4,
} from '../src/index.js';

describe('MockDs4Device & cloneDetector', () => {
  it('verifies a genuine mock DS4 v2 and streams telemetry frames', async () => {
    const mock = new MockDs4Device({ preset: 'STATIC_OFFSET', pollingRateHz: 250 });
    const ring = new TelemetryRingBuffer(500);

    await mock.connect();
    const unsub = mock.onInputFrame((f) => ring.push(f));

    const verification = await verifyGenuineDs4(mock);
    expect(verification.status).toBe('GENUINE_DS4_V2');
    expect(verification.allowHardwareCalibration).toBe(true);
    expect(verification.firmware?.buildDate).toContain('2018');

    await new Promise((r) => setTimeout(r, 80));
    unsub();

    expect(ring.size()).toBeGreaterThan(5);
    const statsBefore = ring.computeStickStats('left');
    expect(statsBefore.offsetMag).toBeGreaterThan(0.05);

    // Run volatile RAM center calibration via SET 0x90
    await mock.sendFeatureReport(
      DS4_REPORT_IDS.SET_CALIBRATION_COMMAND,
      buildCalibCommand(CALIB_ACTION.START, CALIB_DEVICE.ANALOG_STICK, STICK_CALIB_TARGET.CENTER)
    );
    for (let i = 0; i < 4; i++) {
      await mock.sendFeatureReport(
        DS4_REPORT_IDS.SET_CALIBRATION_COMMAND,
        buildCalibCommand(CALIB_ACTION.MEASURE, CALIB_DEVICE.ANALOG_STICK, STICK_CALIB_TARGET.CENTER)
      );
    }
    await mock.sendFeatureReport(
      DS4_REPORT_IDS.SET_CALIBRATION_COMMAND,
      buildCalibCommand(CALIB_ACTION.STOP, CALIB_DEVICE.ANALOG_STICK, STICK_CALIB_TARGET.CENTER)
    );

    ring.clear();
    const unsub2 = mock.onInputFrame((f) => ring.push(f));
    await new Promise((r) => setTimeout(r, 80));
    unsub2();

    const statsAfter = ring.computeStickStats('left');
    expect(statsAfter.offsetMag).toBeLessThan(0.03);

    await mock.disconnect();
  });

  it('locks hardware calibration when a clone controller is detected', async () => {
    const clone = new MockDs4Device({ simulateClone: true });
    await clone.connect();

    const verification = await verifyGenuineDs4(clone);
    expect(verification.status).toBe('POSSIBLE_CLONE');
    expect(verification.allowHardwareCalibration).toBe(false);

    await clone.disconnect();
  });
});
