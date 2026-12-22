import type { TelemetryFrame } from '../hid/ds4Protocol.js';

export interface LiveStickStats {
  meanX: number;
  meanY: number;
  offsetMag: number;
  jitterRms: number;
  maxRadius: number;
  sampleCount: number;
}

/**
 * Fixed-capacity ring buffer for 250 Hz controller telemetry frames.
 */
export class TelemetryRingBuffer {
  private readonly capacity: number;
  private readonly buffer: Array<TelemetryFrame | undefined>;
  private head = 0;
  private count = 0;

  constructor(capacity = 2500) {
    this.capacity = Math.max(16, capacity);
    this.buffer = new Array<TelemetryFrame | undefined>(this.capacity);
  }

  push(frame: TelemetryFrame): void {
    this.buffer[this.head] = frame;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    this.buffer.fill(undefined);
  }

  size(): number {
    return this.count;
  }

  /**
   * Returns up to the most recent `limit` frames in chronological order (oldest -> newest).
   */
  getRecent(limit = this.count): TelemetryFrame[] {
    const n = Math.min(limit, this.count);
    const out: TelemetryFrame[] = new Array(n);
    const start = (this.head - n + this.capacity) % this.capacity;
    for (let i = 0; i < n; i++) {
      out[i] = this.buffer[(start + i) % this.capacity]!;
    }
    return out;
  }

  /**
   * Estimates live USB HID polling rate in Hz from the last `windowSize` frames.
   */
  estimatePollingRateHz(windowSize = 100): number {
    const recent = this.getRecent(windowSize);
    if (recent.length < 2) return 0;
    const dtMs = recent[recent.length - 1].timestampMs - recent[0].timestampMs;
    if (dtMs <= 0) return 0;
    return Math.round(((recent.length - 1) / dtMs) * 1000);
  }

  /**
   * Computes rolling mean offset, jitter RMS, and max radius for a stick over the recent window.
   */
  computeStickStats(stick: 'left' | 'right', windowSize = 250): LiveStickStats {
    const recent = this.getRecent(windowSize);
    const n = recent.length;
    if (n === 0) {
      return { meanX: 0, meanY: 0, offsetMag: 0, jitterRms: 0, maxRadius: 0, sampleCount: 0 };
    }

    let sumX = 0;
    let sumY = 0;
    let maxRadius = 0;

    for (let i = 0; i < n; i++) {
      const x = stick === 'left' ? recent[i].norm.lx : recent[i].norm.rx;
      const y = stick === 'left' ? recent[i].norm.ly : recent[i].norm.ry;
      sumX += x;
      sumY += y;
      const r = Math.hypot(x, y);
      if (r > maxRadius) maxRadius = r;
    }

    const meanX = sumX / n;
    const meanY = sumY / n;

    let sqDev = 0;
    for (let i = 0; i < n; i++) {
      const x = stick === 'left' ? recent[i].norm.lx : recent[i].norm.rx;
      const y = stick === 'left' ? recent[i].norm.ly : recent[i].norm.ry;
      const dx = x - meanX;
      const dy = y - meanY;
      sqDev += dx * dx + dy * dy;
    }

    return {
      meanX,
      meanY,
      offsetMag: Math.hypot(meanX, meanY),
      jitterRms: Math.sqrt(sqDev / n),
      maxRadius,
      sampleCount: n,
    };
  }
}
