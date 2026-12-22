import { describe, expect, it } from 'vitest';
import {
  OneEuroStickFilter,
  applyDeadzoneFilter,
  classifyStickDrift,
  computeOptimalDeadzone,
  extractStickFeatures,
  type TelemetryFrame,
} from '../src/index.js';

function makeFrames(
  count: number,
  gen: (i: number) => { lx: number; ly: number }
): TelemetryFrame[] {
  const out: TelemetryFrame[] = [];
  for (let i = 0; i < count; i++) {
    const { lx, ly } = gen(i);
    out.push({
      timestampMs: i * 4, // 250 Hz
      raw: { lx: 128, ly: 128, rx: 128, ry: 128 },
      norm: { lx, ly, rx: 0, ry: 0 },
      l2: 0,
      r2: 0,
      batteryPct: 90,
      usbCharging: true,
    });
  }
  return out;
}

describe('AI Drift Classifier & Deadzone Optimizer', () => {
  it('classifies a clean stick as HEALTHY with grade A+', () => {
    const frames = makeFrames(250, (i) => ({
      lx: 0.005 + Math.sin(i) * 0.002,
      ly: -0.004 + Math.cos(i) * 0.002,
    }));
    const features = extractStickFeatures(frames, 'left');
    const result = classifyStickDrift(features);

    expect(result.archetype).toBe('HEALTHY');
    expect(result.healthGrade).toBe('A+');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('classifies steady off-center stick as STATIC_OFFSET', () => {
    const frames = makeFrames(250, (i) => ({
      lx: 0.085 + Math.sin(i) * 0.003,
      ly: -0.055 + Math.cos(i) * 0.003,
    }));
    const features = extractStickFeatures(frames, 'left');
    const result = classifyStickDrift(features);

    expect(result.archetype).toBe('STATIC_OFFSET');
    expect(features.offsetMag).toBeCloseTo(Math.hypot(0.085, -0.055), 2);
  });

  it('classifies erratic wiper spikes as SEVERE_HARDWARE_FAULT', () => {
    const frames = makeFrames(250, (i) => ({
      lx: i % 15 === 0 ? 0.35 : -0.14,
      ly: i % 17 === 0 ? -0.32 : 0.12,
    }));
    const features = extractStickFeatures(frames, 'left');
    const result = classifyStickDrift(features);

    expect(result.archetype).toBe('SEVERE_HARDWARE_FAULT');
    expect(result.healthGrade).toBe('F');
  });

  it('computes balanced deadzone that eliminates 100% of resting drift and preserves outer range', () => {
    const frames = makeFrames(250, (i) => ({
      lx: 0.06 + Math.sin(i * 0.3) * 0.012,
      ly: -0.025 + Math.cos(i * 0.3) * 0.008,
    }));
    const features = extractStickFeatures(frames, 'left');
    const rec = computeOptimalDeadzone(features, 'balanced');

    // Elliptical deadzone should be tighter on Y than X for asymmetric drift
    expect(rec.ellipticalX).toBeGreaterThan(rec.ellipticalY);

    // Every resting frame must be cleanly suppressed inside the elliptical deadzone
    let leaked = 0;
    for (const f of frames) {
      const out = applyDeadzoneFilter(f.norm.lx, f.norm.ly, {
        shape: 'elliptical',
        radial: rec.radial,
        ellipticalX: rec.ellipticalX,
        ellipticalY: rec.ellipticalY,
        curveGamma: rec.curveGamma,
      });
      if (!out.inDeadzone) leaked++;
    }
    expect(leaked).toBe(0);

    // Full outer deflection (1.0, 0.0) must still reach 1.0 cleanly
    const fullDeflect = applyDeadzoneFilter(1.0, 0.0, {
      shape: 'elliptical',
      radial: rec.radial,
      ellipticalX: rec.ellipticalX,
      ellipticalY: rec.ellipticalY,
      curveGamma: rec.curveGamma,
    });
    expect(fullDeflect.inDeadzone).toBe(false);
    expect(fullDeflect.x).toBeCloseTo(1.0, 3);
  });

  it('smooths high-frequency jitter with OneEuroStickFilter', () => {
    const filter = new OneEuroStickFilter(4.0, 15.0);
    let last = { x: 0, y: 0 };
    for (let i = 0; i < 40; i++) {
      const jitter = i % 2 === 0 ? 0.02 : -0.02;
      last = filter.filter(jitter, -jitter, i * 4);
    }
    expect(Math.abs(last.x)).toBeLessThan(0.015);
  });
});
