import { useEffect, useRef, type MutableRefObject } from 'react';
import {
  CIRCULARITY_SECTORS,
  type CircularitySnapshot,
  type CircularityTracker,
  type LiveStickStats,
  type TelemetryFrame,
  type TelemetryRingBuffer,
} from '@ds4-ai/core';

interface StickScopeCanvasProps {
  stick: 'left' | 'right';
  label: string;
  isConnected: boolean;
  latestFrame: TelemetryFrame | null;
  stats: LiveStickStats;
  circularity: CircularitySnapshot;
  ringRef: MutableRefObject<TelemetryRingBuffer>;
  circRef: MutableRefObject<CircularityTracker>;
  latestFrameRef: MutableRefObject<TelemetryFrame | null>;
}

const ZOOM_RANGE = 0.2; // 10x center lens spans [-0.20, +0.20]

export function StickScopeCanvas({
  stick,
  label,
  isConnected,
  latestFrame,
  stats,
  circularity,
  ringRef,
  circRef,
  latestFrameRef,
}: StickScopeCanvasProps) {
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const frame = latestFrameRef.current;
      const x = frame ? (stick === 'left' ? frame.norm.lx : frame.norm.rx) : 0;
      const y = frame ? (stick === 'left' ? frame.norm.ly : frame.norm.ry) : 0;

      // 1. Render Full-Range + 72-Sector Circularity Scope
      const fullCanvas = fullCanvasRef.current;
      if (fullCanvas) {
        const ctx = fullCanvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const size = 240;
          if (fullCanvas.width !== size * dpr) {
            fullCanvas.width = size * dpr;
            fullCanvas.height = size * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, size, size);

          const cx = size / 2;
          const cy = size / 2;
          const radius = 92;

          // Subtle background grid
          ctx.strokeStyle = 'rgba(63, 63, 70, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, 12);
          ctx.lineTo(cx, size - 12);
          ctx.moveTo(12, cy);
          ctx.lineTo(size - 12, cy);
          ctx.stroke();

          // Concentric reference rings (0.5 and 1.0 unit circle)
          ctx.strokeStyle = 'rgba(82, 82, 91, 0.35)';
          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(113, 113, 122, 0.65)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();

          // 72-Sector Circularity Overlay
          const snap = circRef.current.getSnapshot();
          for (let i = 0; i < CIRCULARITY_SECTORS; i++) {
            const r = snap.sectors[i];
            if (r < 0.7) continue;
            const a0 = (i / CIRCULARITY_SECTORS) * Math.PI * 2;
            const a1 = ((i + 1) / CIRCULARITY_SECTORS) * Math.PI * 2;
            const clampedR = Math.min(1.22, r) * radius;

            // Color code: cyan for normal overshoot (~1.0-1.10), amber for heavy overshoot, rose for undershoot
            if (r < 0.96) {
              ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
            } else if (r <= 1.12) {
              ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
            } else {
              ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
            }

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, clampedR, a0, a1);
            ctx.closePath();
            ctx.fill();
          }

          // Live stick vector + dot
          const px = cx + x * radius;
          const py = cy + y * radius;

          ctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.fillStyle = isConnected ? '#22d3ee' : '#52525b';
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // 2. Render 10x Magnified Center Lens (±0.20 range)
      const zoomCanvas = zoomCanvasRef.current;
      if (zoomCanvas) {
        const ctx = zoomCanvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const size = 240;
          if (zoomCanvas.width !== size * dpr) {
            zoomCanvas.width = size * dpr;
            zoomCanvas.height = size * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, size, size);

          const cx = size / 2;
          const cy = size / 2;
          const radius = 96; // maps ±0.20 -> ±96px

          // Reference rings: 0.03 (tight target), 0.05 (5% deadzone), 0.10 (10%), 0.20 (edge)
          const rings = [
            { val: 0.03, color: 'rgba(16, 185, 129, 0.45)', dash: [3, 3] },
            { val: 0.05, color: 'rgba(34, 211, 238, 0.35)', dash: [] },
            { val: 0.1, color: 'rgba(251, 191, 36, 0.25)', dash: [4, 4] },
            { val: 0.2, color: 'rgba(113, 113, 122, 0.45)', dash: [] },
          ];

          for (const ring of rings) {
            ctx.save();
            ctx.strokeStyle = ring.color;
            ctx.lineWidth = 1;
            ctx.setLineDash(ring.dash);
            ctx.beginPath();
            ctx.arc(cx, cy, (ring.val / ZOOM_RANGE) * radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Crosshair
          ctx.strokeStyle = 'rgba(82, 82, 91, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, 12);
          ctx.lineTo(cx, size - 12);
          ctx.moveTo(12, cy);
          ctx.lineTo(size - 12, cy);
          ctx.stroke();

          // Recent 250-sample drift cloud
          const recent = ringRef.current.getRecent(250);
          let sumX = 0;
          let sumY = 0;
          let count = 0;

          ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
          for (let i = 0; i < recent.length; i++) {
            const sx = stick === 'left' ? recent[i].norm.lx : recent[i].norm.rx;
            const sy = stick === 'left' ? recent[i].norm.ly : recent[i].norm.ry;
            if (Math.hypot(sx, sy) <= ZOOM_RANGE) {
              const gx = cx + (sx / ZOOM_RANGE) * radius;
              const gy = cy + (sy / ZOOM_RANGE) * radius;
              ctx.fillRect(gx - 1, gy - 1, 2, 2);
              sumX += sx;
              sumY += sy;
              count++;
            }
          }

          // Mean offset vector arrow
          if (count > 5) {
            const mx = sumX / count;
            const my = sumY / count;
            const gx = cx + (mx / ZOOM_RANGE) * radius;
            const gy = cy + (my / ZOOM_RANGE) * radius;

            ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(gx, gy);
            ctx.stroke();
          }

          // Live dot (clamped to lens boundary if outside ±0.20)
          const mag = Math.hypot(x, y);
          const clampedMag = Math.min(mag, ZOOM_RANGE);
          const scale = mag > 0 ? clampedMag / mag : 0;
          const dx = cx + ((x * scale) / ZOOM_RANGE) * radius;
          const dy = cy + ((y * scale) / ZOOM_RANGE) * radius;

          ctx.fillStyle = mag > 0.05 ? '#f59e0b' : '#10b981';
          if (!isConnected) ctx.fillStyle = '#52525b';
          ctx.beginPath();
          ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
          ctx.fill();

          // Tiny scale labels
          ctx.fillStyle = 'rgba(161, 161, 170, 0.7)';
          ctx.font = '10px ui-monospace, monospace';
          ctx.fillText('±0.03', cx + 3, cy - (0.03 / ZOOM_RANGE) * radius + 10);
          ctx.fillText('±0.20', cx + 3, 22);
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [stick, isConnected, ringRef, circRef, latestFrameRef]);

  const rawX = latestFrame ? (stick === 'left' ? latestFrame.raw.lx : latestFrame.raw.rx) : 128;
  const rawY = latestFrame ? (stick === 'left' ? latestFrame.raw.ly : latestFrame.raw.ry) : 128;
  const normX = latestFrame ? (stick === 'left' ? latestFrame.norm.lx : latestFrame.norm.rx) : 0;
  const normY = latestFrame ? (stick === 'left' ? latestFrame.norm.ly : latestFrame.norm.ry) : 0;

  const driftStatusColor =
    !isConnected
      ? 'text-zinc-500'
      : stats.offsetMag < 0.03
        ? 'text-emerald-400'
        : stats.offsetMag < 0.06
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">{label}</h2>
          <p className="text-xs text-zinc-500">
            Full-range 72-sector circularity &amp; 10x magnified center scope
          </p>
        </div>
        <div className="text-right font-mono-tabular">
          <div className={`text-sm font-semibold ${driftStatusColor}`}>
            {isConnected ? `${(stats.offsetMag * 100).toFixed(2)}%` : '—'}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Resting Drift</div>
        </div>
      </div>

      {/* Dual Canvases */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col items-center rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-3">
          <div className="mb-1 flex w-full items-center justify-between text-[11px] text-zinc-400">
            <span>Full Range</span>
            <span className="font-mono-tabular text-zinc-500">
              {circularity.avgErrorPct !== null ? `Err ${circularity.avgErrorPct}%` : 'Rotate stick'}
            </span>
          </div>
          <canvas ref={fullCanvasRef} className="h-[240px] w-[240px]" />
        </div>

        <div className="flex flex-col items-center rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-3">
          <div className="mb-1 flex w-full items-center justify-between text-[11px] text-zinc-400">
            <span>10x Center Lens (±0.20)</span>
            <span className="font-mono-tabular text-zinc-500">
              RMS {(stats.jitterRms * 100).toFixed(2)}%
            </span>
          </div>
          <canvas ref={zoomCanvasRef} className="h-[240px] w-[240px]" />
        </div>
      </div>

      {/* Numeric Readouts */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Normalized X / Y</div>
          <div className="mt-0.5 font-mono-tabular text-xs text-zinc-200">
            {normX >= 0 ? '+' : ''}
            {normX.toFixed(3)} / {normY >= 0 ? '+' : ''}
            {normY.toFixed(3)}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Raw 8-bit ADC</div>
          <div className="mt-0.5 font-mono-tabular text-xs text-zinc-200">
            {rawX} / {rawY} <span className="text-zinc-500">(0–255)</span>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">72-Sector Cover</div>
          <div className="mt-0.5 font-mono-tabular text-xs text-zinc-200">
            {circularity.coveragePct}%{' '}
            <span className="text-zinc-500">({circularity.coveredCount}/72)</span>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Cardinal N/S/W/E</div>
          <div className="mt-0.5 font-mono-tabular text-[11px] text-zinc-300">
            {circularity.cardinalReach.north.toFixed(2)} · {circularity.cardinalReach.south.toFixed(2)}{' '}
            · {circularity.cardinalReach.west.toFixed(2)} · {circularity.cardinalReach.east.toFixed(2)}
          </div>
        </div>
      </div>
    </section>
  );
}
