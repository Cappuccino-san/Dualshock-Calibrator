/**
 * 72-Sector (5° per bin) Stick Circularity & Cardinal Reach Tracker.
 * Stock DualShock 4 controllers typically exhibit ~7%–9% average circularity error.
 */

export const CIRCULARITY_SECTORS = 72;

export interface CardinalReach {
  north: number; // -Y
  south: number; // +Y
  west: number;  // -X
  east: number;  // +X
}

export interface CircularitySnapshot {
  sectors: Float32Array; // Max radius recorded per 5° bin (0..1.414)
  coveredCount: number;
  coveragePct: number;
  avgErrorPct: number | null; // Null until >= 12 sectors have outer data
  cardinalReach: CardinalReach;
}

export class CircularityTracker {
  private readonly sectors = new Float32Array(CIRCULARITY_SECTORS);
  private readonly minOuterThreshold = 0.7;

  record(x: number, y: number): void {
    const r = Math.hypot(x, y);
    if (r < this.minOuterThreshold) return;

    // Angle in [0, 2π) where 0 = East (+X)
    let angle = Math.atan2(y, x);
    if (angle < 0) angle += Math.PI * 2;
    const idx = Math.min(
      CIRCULARITY_SECTORS - 1,
      Math.floor((angle / (Math.PI * 2)) * CIRCULARITY_SECTORS)
    );

    if (r > this.sectors[idx]) {
      this.sectors[idx] = r;
    }
  }

  reset(): void {
    this.sectors.fill(0);
  }

  getSnapshot(): CircularitySnapshot {
    let coveredCount = 0;
    let totalAbsError = 0;

    for (let i = 0; i < CIRCULARITY_SECTORS; i++) {
      const r = this.sectors[i];
      if (r >= this.minOuterThreshold) {
        coveredCount++;
        totalAbsError += Math.abs(r - 1.0);
      }
    }

    const avgErrorPct =
      coveredCount >= 12 ? Number(((totalAbsError / coveredCount) * 100).toFixed(2)) : null;

    // Sector indices: East=0, South=18, West=36, North=54
    const maxNear = (centerIdx: number): number => {
      let best = 0;
      for (let d = -1; d <= 1; d++) {
        const idx = (centerIdx + d + CIRCULARITY_SECTORS) % CIRCULARITY_SECTORS;
        if (this.sectors[idx] > best) best = this.sectors[idx];
      }
      return Number(best.toFixed(3));
    };

    return {
      sectors: new Float32Array(this.sectors),
      coveredCount,
      coveragePct: Math.round((coveredCount / CIRCULARITY_SECTORS) * 100),
      avgErrorPct,
      cardinalReach: {
        east: maxNear(0),
        south: maxNear(18),
        west: maxNear(36),
        north: maxNear(54),
      },
    };
  }
}
