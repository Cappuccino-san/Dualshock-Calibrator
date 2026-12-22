import { describe, expect, it } from 'vitest';
import {
  buildDiagnosticSnapshot,
  buildSteamInputGuide,
  classifyStickDrift,
  computeOptimalDeadzone,
  extractStickFeatures,
  generateDs4WindowsXml,
  type TelemetryFrame,
} from '../src/index.js';

function sampleFrames(lx: number, ly: number): TelemetryFrame[] {
  return Array.from({ length: 120 }, (_, i) => ({
    timestampMs: i * 4,
    raw: { lx: 128, ly: 128, rx: 128, ry: 128 },
    norm: { lx, ly, rx: 0.01, ry: -0.01 },
    l2: 0,
    r2: 0,
    batteryPct: 80,
    usbCharging: true,
  }));
}

describe('Exporters (DS4Windows XML, Steam Input, JSON Snapshot)', () => {
  it('generates valid DS4Windows XML with escaped profile name and computed deadzones', () => {
    const frames = sampleFrames(0.06, -0.04);
    const lFeat = extractStickFeatures(frames, 'left');
    const rFeat = extractStickFeatures(frames, 'right');
    const lClass = classifyStickDrift(lFeat);
    const rClass = classifyStickDrift(rFeat);
    const lDz = computeOptimalDeadzone(lFeat, 'balanced');
    const rDz = computeOptimalDeadzone(rFeat, 'balanced');

    const xml = generateDs4WindowsXml({
      profileName: 'FPS & Competitive <Pro>',
      controllerModel: 'DS4_V2',
      leftDeadzone: lDz,
      rightDeadzone: rDz,
      leftClassification: lClass,
      rightClassification: rClass,
      deadzoneShape: 'radial',
    });

    expect(xml).toContain('<?xml version="1.0" encoding="utf-8"?>');
    expect(xml).toContain('FPS &amp; Competitive &lt;Pro&gt;');
    expect(xml).toContain(`<LSDeadZone>${lDz.ds4WindowsRadial.toFixed(2)}</LSDeadZone>`);
    expect(xml).toContain(`<RSDeadZone>${rDz.ds4WindowsRadial.toFixed(2)}</RSDeadZone>`);
    expect(xml).toContain('<LSDeadZoneType>Radial</LSDeadZoneType>');
  });

  it('generates Steam Input guide and serializable DiagnosticSessionSnapshot', () => {
    const frames = sampleFrames(0.05, 0.02);
    const lFeat = extractStickFeatures(frames, 'left');
    const rFeat = extractStickFeatures(frames, 'right');
    const lClass = classifyStickDrift(lFeat);
    const rClass = classifyStickDrift(rFeat);
    const lDz = computeOptimalDeadzone(lFeat, 'competitive');
    const rDz = computeOptimalDeadzone(rFeat, 'competitive');

    const guide = buildSteamInputGuide(lDz, rDz);
    expect(guide).toContain('Steam Input Calibration Guide');
    expect(guide).toContain(`${lDz.steamUnitsRadial} / 32767`);

    const snap = buildDiagnosticSnapshot({
      deviceInfo: {
        vendorId: 0x054c,
        productId: 0x09cc,
        productName: 'Sony DualShock 4 v2',
        model: 'DS4_V2',
        transport: 'mock',
        isConnected: true,
      },
      verification: null,
      preset: 'competitive',
      left: { features: lFeat, classification: lClass, deadzone: lDz },
      right: { features: rFeat, classification: rClass, deadzone: rDz },
      calibrationComparison: null,
    });

    const parsed = JSON.parse(JSON.stringify(snap));
    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.sticks.left.deadzone.preset).toBe('competitive');
  });
});
