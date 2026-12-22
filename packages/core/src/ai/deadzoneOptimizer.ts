import type { StickFeatures } from './featureExtractor.js';

export type MarginPreset = 'competitive' | 'balanced' | 'safe';
export type DeadzoneShape = 'elliptical' | 'radial' | 'axial';

export interface DeadzoneRecommendation {
  preset: MarginPreset;
  radial: number;       // 0.025..0.35
  ellipticalX: number;  // 0.025..0.35
  ellipticalY: number;  // 0.025..0.35
  curveGamma: number;   // 1.0 = linear, >1.0 = finer low-end aim
  steamUnitsRadial: number; // 0..32767 scale
  ds4WindowsRadial: number; // 0.00..1.00 rounded to 2 decimals
}

export interface DeadzoneFilterConfig {
  shape: DeadzoneShape;
  radial: number;
  ellipticalX: number;
  ellipticalY: number;
  curveGamma: number;
  centerTrimX?: number;
  centerTrimY?: number;
}

const MARGIN_MULTIPLIERS: Record<MarginPreset, number> = {
  competitive: 1.15,
  balanced: 1.25,
  safe: 1.4,
};

const MIN_DEADZONE = 0.025; // ~3 LSB hardware ADC floor
const MAX_DEADZONE = 0.35;

function clampDeadzone(val: number): number {
  return Number(Math.max(MIN_DEADZONE, Math.min(MAX_DEADZONE, val)).toFixed(4));
}

/**
 * Computes optimal radial and asymmetric elliptical deadzones + response curve gamma
 * from extracted stick telemetry features.
 */
export function computeOptimalDeadzone(
  features: StickFeatures,
  preset: MarginPreset = 'balanced'
): DeadzoneRecommendation {
  const mult = MARGIN_MULTIPLIERS[preset];

  // Use 99.5th percentile drift envelope + jitter cushion
  const rawRadial = (features.p99Radius + features.jitterRms * 0.5) * mult;
  const rawEllipX = (features.p99AbsX + features.stdX * 0.5) * mult;
  const rawEllipY = (features.p99AbsY + features.stdY * 0.5) * mult;

  const radial = clampDeadzone(rawRadial);
  const ellipticalX = clampDeadzone(rawEllipX);
  const ellipticalY = clampDeadzone(rawEllipY);

  // Slightly soften low-end curve when larger deadzones are needed so micro-aim stays controllable
  const curveGamma = radial > 0.12 ? 1.25 : radial > 0.07 ? 1.1 : 1.0;

  return {
    preset,
    radial,
    ellipticalX,
    ellipticalY,
    curveGamma,
    steamUnitsRadial: Math.round(radial * 32767),
    ds4WindowsRadial: Number(radial.toFixed(2)),
  };
}

/**
 * Applies smooth scaled deadzone filtering (preserving full [0, 1] outer range with zero jump).
 */
export function applyDeadzoneFilter(
  x: number,
  y: number,
  config: DeadzoneFilterConfig
): { x: number; y: number; inDeadzone: boolean } {
  const tx = x - (config.centerTrimX ?? 0);
  const ty = y - (config.centerTrimY ?? 0);
  const gamma = Math.max(0.5, Math.min(2.5, config.curveGamma));

  if (config.shape === 'axial') {
    const scaleAxis = (v: number, dz: number): number => {
      const a = Math.abs(v);
      if (a <= dz) return 0;
      const norm = Math.min(1, (a - dz) / (1 - dz));
      return Math.sign(v) * Math.pow(norm, gamma);
    };
    const ox = scaleAxis(tx, config.ellipticalX);
    const oy = scaleAxis(ty, config.ellipticalY);
    return { x: ox, y: oy, inDeadzone: ox === 0 && oy === 0 };
  }

  if (config.shape === 'elliptical') {
    const dx = Math.max(1e-4, config.ellipticalX);
    const dy = Math.max(1e-4, config.ellipticalY);
    // Elliptical normalized distance: <= 1.0 means inside ellipse
    const ellipDist = Math.hypot(tx / dx, ty / dy);
    if (ellipDist <= 1.0) {
      return { x: 0, y: 0, inDeadzone: true };
    }
    const r = Math.hypot(tx, ty);
    if (r === 0) return { x: 0, y: 0, inDeadzone: true };
    const ux = tx / r;
    const uy = ty / r;
    // Exact radius of the ellipse boundary along unit vector (ux, uy)
    const boundaryR = 1.0 / Math.hypot(ux / dx, uy / dy);
    const scaledR = Math.min(1, Math.max(0, (r - boundaryR) / Math.max(1e-4, 1 - boundaryR)));
    const curvedR = Math.pow(scaledR, gamma);
    return { x: ux * curvedR, y: uy * curvedR, inDeadzone: false };
  }

  // Default: Scaled Radial Deadzone
  const r = Math.hypot(tx, ty);
  const dz = config.radial;
  if (r <= dz || r === 0) {
    return { x: 0, y: 0, inDeadzone: true };
  }
  const scaledR = Math.min(1, (r - dz) / Math.max(1e-4, 1 - dz));
  const curvedR = Math.pow(scaledR, gamma);
  return {
    x: (tx / r) * curvedR,
    y: (ty / r) * curvedR,
    inDeadzone: false,
  };
}

/**
 * Lightweight 1-Euro Adaptive Low-Pass Filter for real-time potentiometer jitter suppression.
 * Aggressively smooths micro-jitter when stick velocity is low, while dropping lag to near-zero
 * during fast flicks and aiming sweeps.
 */
export class OneEuroStickFilter {
  private prevX = 0;
  private prevY = 0;
  private prevDx = 0;
  private prevDy = 0;
  private lastTsMs: number | null = null;

  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  constructor(minCutoff = 4.5, beta = 18.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset(): void {
    this.prevX = 0;
    this.prevY = 0;
    this.prevDx = 0;
    this.prevDy = 0;
    this.lastTsMs = null;
  }

  private alpha(cutoff: number, dtSec: number): number {
    const tau = 1.0 / (2.0 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(1e-4, dtSec));
  }

  filter(x: number, y: number, timestampMs: number): { x: number; y: number } {
    if (this.lastTsMs === null) {
      this.prevX = x;
      this.prevY = y;
      this.lastTsMs = timestampMs;
      return { x, y };
    }

    const dtSec = Math.max(0.001, Math.min(0.1, (timestampMs - this.lastTsMs) / 1000));
    this.lastTsMs = timestampMs;

    const aD = this.alpha(this.dCutoff, dtSec);
    const dx = (x - this.prevX) / dtSec;
    const dy = (y - this.prevY) / dtSec;
    const edx = aD * dx + (1 - aD) * this.prevDx;
    const edy = aD * dy + (1 - aD) * this.prevDy;
    this.prevDx = edx;
    this.prevDy = edy;

    const speed = Math.hypot(edx, edy);
    const cutoff = this.minCutoff + this.beta * speed;
    const a = this.alpha(cutoff, dtSec);

    const fx = a * x + (1 - a) * this.prevX;
    const fy = a * y + (1 - a) * this.prevY;
    this.prevX = fx;
    this.prevY = fy;
    return { x: fx, y: fy };
  }
}
