import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Check, Copy, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  OneEuroStickFilter,
  applyDeadzoneFilter,
  computeOptimalDeadzone,
  type DeadzoneShape,
  type MarginPreset,
  type StickFeatures,
  type TelemetryFrame,
} from '@ds4-ai/core';

interface DeadzoneLabProps {
  isConnected: boolean;
  leftFeatures: StickFeatures | null;
  rightFeatures: StickFeatures | null;
  latestFrameRef: MutableRefObject<TelemetryFrame | null>;
}

const ZOOM_SPAN = 0.25; // Shows [-0.25, +0.25] around center so deadzones are super clear

export function DeadzoneLab({
  isConnected,
  leftFeatures,
  rightFeatures,
  latestFrameRef,
}: DeadzoneLabProps) {
  const [activeStick, setActiveStick] = useState<'left' | 'right'>('left');
  const [preset, setPreset] = useState<MarginPreset>('balanced');
  const [shape, setShape] = useState<DeadzoneShape>('elliptical');
  const [enableOneEuro, setEnableOneEuro] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const curveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filterRef = useRef(new OneEuroStickFilter(4.5, 18.0));

  const features = activeStick === 'left' ? leftFeatures : rightFeatures;
  const recommendation = useMemo(
    () => (features ? computeOptimalDeadzone(features, preset) : null),
    [features, preset]
  );

  useEffect(() => {
    filterRef.current.reset();
  }, [activeStick, enableOneEuro]);

  // 60fps Live Raw vs AI-Filtered Deadzone Preview Canvas
  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const canvas = previewCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const size = 240;
          if (canvas.width !== size * dpr) {
            canvas.width = size * dpr;
            canvas.height = size * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, size, size);

          const cx = size / 2;
          const cy = size / 2;
          const radius = 96; // maps ±0.25

          // Grid
          ctx.strokeStyle = 'rgba(63, 63, 70, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, 12);
          ctx.lineTo(cx, size - 12);
          ctx.moveTo(12, cy);
          ctx.lineTo(size - 12, cy);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(82, 82, 91, 0.35)';
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();

          // Draw AI Deadzone Geometry
          if (recommendation) {
            ctx.fillStyle = 'rgba(34, 211, 238, 0.12)';
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
            ctx.lineWidth = 1.5;

            if (shape === 'radial') {
              const rPx = Math.min(1, recommendation.radial / ZOOM_SPAN) * radius;
              ctx.beginPath();
              ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else if (shape === 'elliptical') {
              const rxPx = Math.min(1, recommendation.ellipticalX / ZOOM_SPAN) * radius;
              const ryPx = Math.min(1, recommendation.ellipticalY / ZOOM_SPAN) * radius;
              ctx.beginPath();
              ctx.ellipse(cx, cy, rxPx, ryPx, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else {
              // Axial cross bands
              const rxPx = Math.min(1, recommendation.ellipticalX / ZOOM_SPAN) * radius;
              const ryPx = Math.min(1, recommendation.ellipticalY / ZOOM_SPAN) * radius;
              ctx.fillRect(cx - rxPx, 12, rxPx * 2, size - 24);
              ctx.fillRect(12, cy - ryPx, size - 24, ryPx * 2);
              ctx.strokeRect(cx - rxPx, cy - ryPx, rxPx * 2, ryPx * 2);
            }
          }

          // Plot Raw Dot (Amber) & AI-Filtered Dot (Emerald)
          const frame = latestFrameRef.current;
          if (frame && recommendation) {
            const rawX = activeStick === 'left' ? frame.norm.lx : frame.norm.rx;
            const rawY = activeStick === 'left' ? frame.norm.ly : frame.norm.ry;

            const smoothed = enableOneEuro
              ? filterRef.current.filter(rawX, rawY, frame.timestampMs)
              : { x: rawX, y: rawY };

            const filtered = applyDeadzoneFilter(smoothed.x, smoothed.y, {
              shape,
              radial: recommendation.radial,
              ellipticalX: recommendation.ellipticalX,
              ellipticalY: recommendation.ellipticalY,
              curveGamma: recommendation.curveGamma,
            });

            const clampToLens = (vx: number, vy: number) => {
              const m = Math.hypot(vx, vy);
              const cm = Math.min(m, ZOOM_SPAN);
              const s = m > 0 ? cm / m : 0;
              return {
                px: cx + ((vx * s) / ZOOM_SPAN) * radius,
                py: cy + ((vy * s) / ZOOM_SPAN) * radius,
              };
            };

            const rawPt = clampToLens(rawX, rawY);
            const filtPt = clampToLens(filtered.x, filtered.y);

            // Raw dot
            ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
            ctx.beginPath();
            ctx.arc(rawPt.px, rawPt.py, 4, 0, Math.PI * 2);
            ctx.fill();

            // Filtered output dot
            ctx.fillStyle = '#10b981';
            ctx.beginPath();
            ctx.arc(filtPt.px, filtPt.py, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#09090b';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }

          ctx.fillStyle = 'rgba(161, 161, 170, 0.7)';
          ctx.font = '10px ui-monospace, monospace';
          ctx.fillText('±0.25 zoom', 10, 18);
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeStick, recommendation, shape, enableOneEuro, latestFrameRef]);

  // Draw Response Curve Graph (Input 0..1 -> Output 0..1)
  useEffect(() => {
    const canvas = curveCanvasRef.current;
    if (!canvas || !recommendation) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = 260;
    const h = 180;
    if (canvas.width !== w * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = 26;
    const plotW = w - pad * 2;
    const plotH = h - pad * 2;

    // Axes
    ctx.strokeStyle = 'rgba(82, 82, 91, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, pad);
    ctx.lineTo(pad, pad + plotH);
    ctx.lineTo(pad + plotW, pad + plotH);
    ctx.stroke();

    // Linear 1:1 reference dashed line
    ctx.save();
    ctx.strokeStyle = 'rgba(113, 113, 122, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, pad + plotH);
    ctx.lineTo(pad + plotW, pad);
    ctx.stroke();
    ctx.restore();

    // Deadzone shaded region
    const dz = shape === 'radial' ? recommendation.radial : recommendation.ellipticalX;
    ctx.fillStyle = 'rgba(34, 211, 238, 0.1)';
    ctx.fillRect(pad, pad, dz * plotW, plotH);

    // Scaled Rescaled Output Curve
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const inp = i / 100;
      const out =
        inp <= dz
          ? 0
          : Math.pow((inp - dz) / Math.max(1e-4, 1 - dz), recommendation.curveGamma);
      const px = pad + inp * plotW;
      const py = pad + (1 - out) * plotH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(161, 161, 170, 0.8)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('Input Stick', pad + plotW - 62, h - 6);
    ctx.fillText('Output', 4, 16);
    ctx.fillStyle = '#22d3ee';
    ctx.fillText(`DZ ${(dz * 100).toFixed(1)}%`, pad + dz * plotW + 4, pad + plotH - 6);
  }, [recommendation, shape]);

  const copyValue = (key: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              AI Deadzone Optimizer &amp; Live Filter Lab
            </h2>
            <p className="text-xs text-zinc-500">
              Compare raw drifting ADC input (amber) vs. AI-stabilized output (emerald) in real time
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {(['left', 'right'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setActiveStick(s)}
                className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                  activeStick === s ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {s} Stick
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {(['competitive', 'balanced', 'safe'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                  preset === p ? 'bg-cyan-500/20 text-cyan-300' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {(['elliptical', 'radial', 'axial'] as const).map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => setShape(sh)}
                className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                  shape === sh ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {sh}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setEnableOneEuro((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition ${
              enableOneEuro
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            1-Euro Filter: {enableOneEuro ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {!isConnected || !recommendation ? (
        <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 px-4 py-8 text-center text-xs text-zinc-500">
          Connect a controller or launch the Mock Simulator to preview live AI deadzone filtering.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Live Raw vs AI Filtered Scope */}
          <div className="flex flex-col items-center rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-4">
            <div className="mb-2 flex w-full items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-300">Live Raw vs. AI Output</span>
              <span className="flex items-center gap-2 text-[10px]">
                <span className="text-amber-400">● Raw</span>
                <span className="text-emerald-400">● AI Out</span>
              </span>
            </div>
            <canvas ref={previewCanvasRef} className="h-[240px] w-[240px]" />
          </div>

          {/* Scaled Response Curve */}
          <div className="flex flex-col items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-4">
            <div className="mb-2 flex w-full items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-300">Scaled Rescaling Curve</span>
              <span className="font-mono-tabular text-zinc-500">
                γ = {recommendation.curveGamma.toFixed(2)}
              </span>
            </div>
            <canvas ref={curveCanvasRef} className="h-[180px] w-[260px]" />
            <p className="mt-2 text-center text-[11px] text-zinc-500">
              Smoothly rescales usable range to [0, 1] outside the deadzone so fine aim stays linear.
            </p>
          </div>

          {/* Ready-to-Apply Settings Card */}
          <div className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-4">
            <div className="space-y-3">
              <div className="text-xs font-semibold text-zinc-200">
                Optimal Deadzone Settings ({preset})
              </div>

              {[
                {
                  key: 'radial',
                  label: 'In-Game / Radial Deadzone',
                  value: `${(recommendation.radial * 100).toFixed(1)}%`,
                  copy: (recommendation.radial * 100).toFixed(1),
                },
                {
                  key: 'elliptical',
                  label: 'Elliptical X / Y Deadzone',
                  value: `${(recommendation.ellipticalX * 100).toFixed(1)}% × ${(
                    recommendation.ellipticalY * 100
                  ).toFixed(1)}%`,
                  copy: `X=${(recommendation.ellipticalX * 100).toFixed(1)}%, Y=${(
                    recommendation.ellipticalY * 100
                  ).toFixed(1)}%`,
                },
                {
                  key: 'ds4w',
                  label: 'DS4Windows DeadZone',
                  value: recommendation.ds4WindowsRadial.toFixed(2),
                  copy: recommendation.ds4WindowsRadial.toFixed(2),
                },
                {
                  key: 'steam',
                  label: 'Steam Input Inner Deadzone',
                  value: `${recommendation.steamUnitsRadial} / 32767`,
                  copy: String(recommendation.steamUnitsRadial),
                },
              ].map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-900/60 px-3 py-2"
                >
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      {row.label}
                    </div>
                    <div className="font-mono-tabular text-xs font-semibold text-zinc-100">
                      {row.value}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue(row.key, row.copy)}
                    className="rounded-md border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-400 transition hover:text-zinc-100"
                    title="Copy value"
                  >
                    {copiedKey === row.key ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
