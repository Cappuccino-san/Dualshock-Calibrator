import { describe, expect, it } from 'vitest';
import { CircularityTracker, CIRCULARITY_SECTORS } from '../src/index.js';

describe('CircularityTracker', () => {
  it('computes 0% average circularity error for a perfect unit circle', () => {
    const tracker = new CircularityTracker();
    for (let i = 0; i < 360; i++) {
      const rad = (i * Math.PI) / 180;
      tracker.record(Math.cos(rad), Math.sin(rad));
    }

    const snap = tracker.getSnapshot();
    expect(snap.coveredCount).toBe(CIRCULARITY_SECTORS);
    expect(snap.coveragePct).toBe(100);
    expect(snap.avgErrorPct).toBeCloseTo(0, 1);
    expect(snap.cardinalReach.east).toBeCloseTo(1, 2);
    expect(snap.cardinalReach.west).toBeCloseTo(1, 2);
    expect(snap.cardinalReach.north).toBeCloseTo(1, 2);
    expect(snap.cardinalReach.south).toBeCloseTo(1, 2);
  });

  it('ignores resting samples near center', () => {
    const tracker = new CircularityTracker();
    tracker.record(0.05, -0.02);
    const snap = tracker.getSnapshot();
    expect(snap.coveredCount).toBe(0);
    expect(snap.avgErrorPct).toBeNull();
  });
});
