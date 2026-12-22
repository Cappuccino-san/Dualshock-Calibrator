import { describe, expect, it } from 'vitest';
import {
  CalibrationFsm,
  DS4_REPORT_IDS,
  MockDs4Device,
  TelemetryRingBuffer,
  verifyGenuineDs4,
} from '../src/index.js';

describe('CalibrationFsm', () => {
  it('runs one-click volatile center calibration and reduces static drift', async () => {
    const mock = new MockDs4Device({ preset: 'STATIC_OFFSET', pollingRateHz: 250 });
    await mock.connect();
    const verification = await verifyGenuineDs4(mock);

    const fsm = new CalibrationFsm(mock, verification, {
      baselineDurationMs: 100,
      verifyDurationMs: 100,
      settleHoldMs: 40,
      settleVelocityThreshold: 0.03,
    });

    const comparison = await fsm.runCenterCalibration('QUICK_AUTO');
    expect(comparison.before.left.offsetMag).toBeGreaterThan(0.05);
    expect(comparison.after.left.offsetMag).toBeLessThan(0.03);
    expect(comparison.leftImprovementPct).toBeGreaterThan(50);

    const snap = fsm.getSnapshot();
    expect(snap.step).toBe('VOLATILE_READY');
    expect(snap.canCommitNvs).toBe(true);

    // Verify NVS remains locked during volatile calibration
    expect(mock.isNvsUnlocked()).toBe(false);

    // Unplugging without NVS commit should revert to original drift on reconnect
    await mock.disconnect();
    await mock.connect();
    const ring = new TelemetryRingBuffer(100);
    const unsub = mock.onInputFrame((f) => ring.push(f));
    await new Promise((r) => setTimeout(r, 70));
    unsub();
    expect(ring.computeStickStats('left').offsetMag).toBeGreaterThan(0.05);

    await mock.disconnect();
  });

  it('commits calibration permanently via SET 0xA0 unlock then immediately re-locks', async () => {
    const mock = new MockDs4Device({ preset: 'STATIC_OFFSET', pollingRateHz: 250 });
    await mock.connect();
    const verification = await verifyGenuineDs4(mock);

    const fsm = new CalibrationFsm(mock, verification, {
      baselineDurationMs: 80,
      verifyDurationMs: 80,
      settleHoldMs: 30,
      settleVelocityThreshold: 0.03,
    });

    await fsm.runCenterCalibration('QUICK_AUTO');
    await fsm.commitToNvs();

    expect(fsm.getSnapshot().step).toBe('COMMITTED');
    expect(mock.isNvsUnlocked()).toBe(false); // Safely re-locked after write

    // Verify exact SET 0xA0 unlock and lock packets were sent
    const a0Reports = mock.sentReports.filter((r) => r.reportId === DS4_REPORT_IDS.SET_TEST_COMMAND);
    expect(a0Reports.some((r) => r.data.join(',') === '10,2,62,113,127,137')).toBe(true);
    expect(a0Reports[a0Reports.length - 1].data).toEqual([10, 1, 0]);

    // Disconnect & reconnect: NVS-saved calibration must persist!
    await mock.disconnect();
    await mock.connect();
    const ring = new TelemetryRingBuffer(100);
    const unsub = mock.onInputFrame((f) => ring.push(f));
    await new Promise((r) => setTimeout(r, 80));
    unsub();
    expect(ring.computeStickStats('left').offsetMag).toBeLessThan(0.03);

    await mock.disconnect();
  });

  it('blocks calibration on detected clone controllers', async () => {
    const clone = new MockDs4Device({ simulateClone: true });
    await clone.connect();
    const verification = await verifyGenuineDs4(clone);

    const fsm = new CalibrationFsm(clone, verification);
    await expect(fsm.runCenterCalibration('QUICK_AUTO')).rejects.toThrow(/locked/i);
    expect(fsm.getSnapshot().step).toBe('ERROR');

    await clone.disconnect();
  });
});
