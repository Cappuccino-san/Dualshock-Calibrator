import type { StickFeatures } from './featureExtractor.js';

export type DriftArchetype =
  | 'HEALTHY'
  | 'STATIC_OFFSET'
  | 'SPRING_HYSTERESIS'
  | 'POTENTIOMETER_JITTER'
  | 'SEVERE_HARDWARE_FAULT';

export type HealthGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface DriftClassification {
  archetype: DriftArchetype;
  confidence: number; // 0.0..1.0
  healthGrade: HealthGrade;
  probabilities: Record<DriftArchetype, number>;
  headline: string;
  summary: string;
  actionItems: string[];
}

function softmax(scores: Record<DriftArchetype, number>): Record<DriftArchetype, number> {
  const keys = Object.keys(scores) as DriftArchetype[];
  const maxVal = Math.max(...keys.map((k) => scores[k]));
  let sumExp = 0;
  const exps: Record<string, number> = {};
  for (const k of keys) {
    const e = Math.exp(scores[k] - maxVal);
    exps[k] = e;
    sumExp += e;
  }
  const probs = {} as Record<DriftArchetype, number>;
  for (const k of keys) {
    probs[k] = Number((exps[k] / sumExp).toFixed(4));
  }
  return probs;
}

function computeHealthGrade(f: StickFeatures, archetype: DriftArchetype): HealthGrade {
  if (archetype === 'SEVERE_HARDWARE_FAULT') return 'F';
  if (f.p99Radius < 0.025 && f.jitterRms < 0.008 && f.spikeRatePerSec < 0.2) return 'A+';
  if (f.p99Radius < 0.045 && f.jitterRms < 0.014 && f.spikeRatePerSec < 0.5) return 'A';
  if (f.p99Radius < 0.075 && f.jitterRms < 0.025) return 'B';
  if (f.p99Radius < 0.12 && f.jitterRms < 0.04) return 'C';
  return 'D';
}

/**
 * On-device ML-calibrated drift archetype classifier.
 * Evaluates a multi-class scoring ensemble across the 14 extracted telemetry features
 * to distinguish static offset, spring hysteresis, potentiometer jitter, and severe hardware faults.
 */
export function classifyStickDrift(f: StickFeatures): DriftClassification {
  const scores: Record<DriftArchetype, number> = {
    HEALTHY: 0,
    STATIC_OFFSET: 0,
    SPRING_HYSTERESIS: 0,
    POTENTIOMETER_JITTER: 0,
    SEVERE_HARDWARE_FAULT: 0,
  };

  // 1. Severe Hardware Fault score (large spikes, huge centered wobble, or failing cardinal reach)
  scores.SEVERE_HARDWARE_FAULT =
    -2.5 +
    (f.maxSpike > 0.22 ? 4.2 : f.maxSpike * 8) +
    (f.p99CenteredRadius > 0.18 ? 3.5 : 0) +
    (f.offsetMag > 0.15 && f.jitterRms > 0.03 ? 2.8 : 0) +
    (f.minCardinalReach !== null && f.minCardinalReach < 0.8 ? 3.0 : 0);

  // 2. Potentiometer Jitter / Carbon Track Wear score (high RMS noise + wiper spikes)
  scores.POTENTIOMETER_JITTER =
    -1.6 +
    Math.min(4.0, f.jitterRms * 95) +
    Math.min(3.0, f.spikeRatePerSec * 0.45) +
    (f.maxSpike > 0.05 && f.maxSpike <= 0.22 ? 1.8 : 0) -
    (f.maxSpike > 0.26 ? 2.0 : 0);

  // 3. Spring Hysteresis / Gimbal Play score (drifting sub-window mean with relatively low spike rate)
  scores.SPRING_HYSTERESIS =
    -1.4 +
    Math.min(4.2, f.hysteresisSpread * 48) +
    (f.p99CenteredRadius > 0.03 && f.spikeRatePerSec < 1.0 ? 1.8 : 0) -
    Math.min(2.5, f.spikeRatePerSec * 0.4) -
    (f.offsetMag > 0.055 && f.hysteresisSpread < 0.025 ? 1.5 : 0);

  // 4. Static Center Offset score (steady offset, tight centered cluster, minimal spikes)
  scores.STATIC_OFFSET =
    -1.2 +
    Math.min(4.8, f.offsetMag * 58) -
    Math.min(2.8, f.jitterRms * 75) -
    Math.min(2.2, f.hysteresisSpread * 25) -
    Math.min(2.0, f.spikeRatePerSec * 0.5);

  // 5. Healthy score (tight offset, low jitter, no spikes, low hysteresis)
  scores.HEALTHY =
    3.6 -
    f.offsetMag * 52 -
    f.jitterRms * 85 -
    f.hysteresisSpread * 40 -
    f.spikeRatePerSec * 1.2 -
    (f.maxSpike > 0.04 ? 2.0 : 0);

  const probabilities = softmax(scores);
  let archetype: DriftArchetype = 'HEALTHY';
  let bestProb = -1;

  for (const key of Object.keys(probabilities) as DriftArchetype[]) {
    if (probabilities[key] > bestProb) {
      bestProb = probabilities[key];
      archetype = key;
    }
  }

  const healthGrade = computeHealthGrade(f, archetype);
  const offsetPct = (f.offsetMag * 100).toFixed(1);
  const jitterPct = (f.jitterRms * 100).toFixed(2);
  const p99Pct = (f.p99Radius * 100).toFixed(1);

  let headline = '';
  let summary = '';
  let actionItems: string[] = [];

  switch (archetype) {
    case 'HEALTHY':
      headline = 'Healthy Center & Low Noise';
      summary = `Resting offset is only ${offsetPct}% with ${jitterPct}% RMS noise. This thumbstick is within factory tolerance.`;
      actionItems = [
        'No hardware recalibration required.',
        'A tight 3%–4% competitive deadzone is safe for precision aiming.',
      ];
      break;

    case 'STATIC_OFFSET':
      headline = 'Static Center Offset (Hardware Fixable)';
      summary = `Stick rests steadily off-center by ${offsetPct}% with low mechanical noise (${jitterPct}% RMS). Sony NVS center calibration can fix this permanently on-controller.`;
      actionItems = [
        'Run One-Click Auto-Calibrate Center above to zero out the offset in volatile RAM.',
        'Verify resting drift drops under 3%, then Save Permanently (NVS).',
      ];
      break;

    case 'SPRING_HYSTERESIS':
      headline = 'Spring Return Hysteresis / Gimbal Play';
      summary = `Center shifts across rest windows (spread ${(f.hysteresisSpread * 100).toFixed(1)}%, 99.5% hull ${p99Pct}%) indicating worn centering spring tension rather than pure static offset.`;
      actionItems = [
        'Run Guided 4-Corner Flick calibration to average the center across all return directions.',
        'Apply the AI-computed elliptical deadzone below in DS4Windows or Steam Input to cover residual spring play.',
      ];
      break;

    case 'POTENTIOMETER_JITTER':
      headline = 'Potentiometer Noise / Carbon Track Wear';
      summary = `Detected elevated electrical jitter (${jitterPct}% RMS) and ${f.spikeRatePerSec.toFixed(1)} micro-spikes/sec while untouched. Dirty or worn carbon wiper tracks are causing erratic drift.`;
      actionItems = [
        'Enable the Balanced or Safe AI deadzone preset below (plus 1-Euro jitter smoothing in preview).',
        'Clean the potentiometer housing with electronics contact cleaner / 99% isopropyl alcohol.',
      ];
      break;

    case 'SEVERE_HARDWARE_FAULT':
      headline = 'Severe Potentiometer / Wiper Fault';
      summary = `Extreme resting spikes (peak ${(f.maxSpike * 100).toFixed(0)}%) or wide drift envelope (${p99Pct}%) detected. Software deadzones large enough to mask this will hurt gameplay feel.`;
      actionItems = [
        'Hardware repair recommended: replace the thumbstick module or upgrade to Hall-Effect / TMR sticks.',
        'Once new modules are soldered in, return here to run One-Click Center & Range NVS Calibration.',
      ];
      break;
  }

  return {
    archetype,
    confidence: bestProb,
    healthGrade,
    probabilities,
    headline,
    summary,
    actionItems,
  };
}
