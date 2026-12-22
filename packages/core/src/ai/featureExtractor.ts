import type { TelemetryFrame } from '../hid/ds4Protocol.js';
import type { CircularitySnapshot } from '../telemetry/circularity.js';

export interface StickFeatures {
  sampleCount: number;
  durationSec: number;
  meanX: number;
  meanY: number;
  offsetMag: number;
  stdX: number;
  stdY: number;
  jitterRms: number;
  p99Radius: number;
  p99CenteredRadius: number;
  p99AbsX: number;
  p99AbsY: number;
  hysteresisSpread: number;
  spikeRatePerSec: number;
  maxSpike: number;
  driftSlope: number;
  circularityErrorPct: number | null;
  minCardinalReach: number | null;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

/**
 * Extracts a 14+ dimensional diagnostic feature vector from high-frequency stick telemetry.
 */
export function extractStickFeatures(
  frames: TelemetryFrame[],
  stick: 'left' | 'right',
  circularity?: CircularitySnapshot | null
): StickFeatures {
  const n = frames.length;
  if (n === 0) {
    return {
      sampleCount: 0,
      durationSec: 0,
      meanX: 0,
      meanY: 0,
      offsetMag: 0,
      stdX: 0,
      stdY: 0,
      jitterRms: 0,
      p99Radius: 0,
      p99CenteredRadius: 0,
      p99AbsX: 0,
      p99AbsY: 0,
      hysteresisSpread: 0,
      spikeRatePerSec: 0,
      maxSpike: 0,
      driftSlope: 0,
      circularityErrorPct: circularity?.avgErrorPct ?? null,
      minCardinalReach: null,
    };
  }

  const xs = new Array<number>(n);
  const ys = new Array<number>(n);
  const radii = new Array<number>(n);
  const absXs = new Array<number>(n);
  const absYs = new Array<number>(n);

  let sumX = 0;
  let sumY = 0;

  for (let i = 0; i < n; i++) {
    const x = stick === 'left' ? frames[i].norm.lx : frames[i].norm.rx;
    const y = stick === 'left' ? frames[i].norm.ly : frames[i].norm.ry;
    xs[i] = x;
    ys[i] = y;
    const r = Math.hypot(x, y);
    radii[i] = r;
    absXs[i] = Math.abs(x);
    absYs[i] = Math.abs(y);
    sumX += x;
    sumY += y;
  }

  const meanX = sumX / n;
  const meanY = sumY / n;
  const offsetMag = Math.hypot(meanX, meanY);

  let varX = 0;
  let varY = 0;
  const centeredRadii = new Array<number>(n);
  let spikeCount = 0;
  let maxSpike = 0;
  const SPIKE_THRESHOLD = 0.045;

  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    varX += dx * dx;
    varY += dy * dy;
    centeredRadii[i] = Math.hypot(dx, dy);

    if (i > 0) {
      const jump = Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      if (jump > maxSpike) maxSpike = jump;
      if (jump > SPIKE_THRESHOLD) spikeCount++;
    }
  }

  const stdX = Math.sqrt(varX / n);
  const stdY = Math.sqrt(varY / n);
  const jitterRms = Math.sqrt((varX + varY) / n);

  const durationSec =
    n >= 2 ? Math.max(0.01, (frames[n - 1].timestampMs - frames[0].timestampMs) / 1000) : 0.01;
  const spikeRatePerSec = spikeCount / durationSec;

  // Estimate slow wander / hysteresis spread by splitting capture into 5 sub-windows
  const chunks = 5;
  let hysteresisSpread = 0;
  if (n >= 25) {
    const chunkSize = Math.floor(n / chunks);
    const chunkMeans: Array<{ x: number; y: number }> = [];
    for (let c = 0; c < chunks; c++) {
      let cx = 0;
      let cy = 0;
      const start = c * chunkSize;
      for (let i = start; i < start + chunkSize; i++) {
        cx += xs[i];
        cy += ys[i];
      }
      chunkMeans.push({ x: cx / chunkSize, y: cy / chunkSize });
    }
    for (let i = 0; i < chunkMeans.length; i++) {
      for (let j = i + 1; j < chunkMeans.length; j++) {
        const dist = Math.hypot(
          chunkMeans[i].x - chunkMeans[j].x,
          chunkMeans[i].y - chunkMeans[j].y
        );
        if (dist > hysteresisSpread) hysteresisSpread = dist;
      }
    }
  }

  // Linear drift slope over capture window (radial creep per second)
  let driftSlope = 0;
  if (n >= 10) {
    const t0 = frames[0].timestampMs;
    let sumT = 0;
    let sumR = 0;
    let sumTR = 0;
    let sumTT = 0;
    for (let i = 0; i < n; i++) {
      const t = (frames[i].timestampMs - t0) / 1000;
      const r = radii[i];
      sumT += t;
      sumR += r;
      sumTR += t * r;
      sumTT += t * t;
    }
    const denom = n * sumTT - sumT * sumT;
    if (Math.abs(denom) > 1e-6) {
      driftSlope = (n * sumTR - sumT * sumR) / denom;
    }
  }

  radii.sort((a, b) => a - b);
  centeredRadii.sort((a, b) => a - b);
  absXs.sort((a, b) => a - b);
  absYs.sort((a, b) => a - b);

  let minCardinalReach: number | null = null;
  if (circularity && circularity.coveredCount >= 24) {
    const { north, south, east, west } = circularity.cardinalReach;
    const reaches = [north, south, east, west].filter((v) => v > 0);
    if (reaches.length === 4) {
      minCardinalReach = Math.min(...reaches);
    }
  }

  return {
    sampleCount: n,
    durationSec,
    meanX,
    meanY,
    offsetMag,
    stdX,
    stdY,
    jitterRms,
    p99Radius: quantile(radii, 0.995),
    p99CenteredRadius: quantile(centeredRadii, 0.995),
    p99AbsX: quantile(absXs, 0.995),
    p99AbsY: quantile(absYs, 0.995),
    hysteresisSpread,
    spikeRatePerSec,
    maxSpike,
    driftSlope,
    circularityErrorPct: circularity?.avgErrorPct ?? null,
    minCardinalReach,
  };
}
