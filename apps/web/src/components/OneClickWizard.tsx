import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  HardDriveDownload,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
  Zap,
} from 'lucide-react';
import type { CalibrationMode, CalibrationSnapshot, HardwareVerificationResult } from '@ds4-ai/core';

interface OneClickWizardProps {
  isConnected: boolean;
  isMock: boolean;
  verification: HardwareVerificationResult | null;
  calibration: CalibrationSnapshot;
  isOptimizing: boolean;
  optimizeStatus: string | null;
  onFullOptimize: (mode: CalibrationMode) => void;
  onStartCenter: (mode: CalibrationMode) => void;
  onStartRange: () => void;
  onFinishRange: () => void;
  onManualSample: () => void;
  onMockFlick: (x: number, y: number) => void;
  onAbort: () => void;
  onOpenNvsModal: () => void;
}

const FLICK_VECTORS: Record<string, [number, number]> = {
  CENTER_SAMPLE_1: [-0.85, -0.85],
  CENTER_SAMPLE_2: [0.85, -0.85],
  CENTER_SAMPLE_3: [-0.85, 0.85],
  CENTER_SAMPLE_4: [0.85, 0.85],
};

export function OneClickWizard({
  isConnected,
  isMock,
  verification,
  calibration,
  isOptimizing,
  optimizeStatus,
  onFullOptimize,
  onStartCenter,
  onStartRange,
  onFinishRange,
  onManualSample,
  onMockFlick,
  onAbort,
  onOpenNvsModal,
}: OneClickWizardProps) {
  const [selectedMode, setSelectedMode] = useState<CalibrationMode>('QUICK_AUTO');

  const isRunning =
    isOptimizing ||
    calibration.step === 'BASELINE_SCAN' ||
    calibration.step === 'CENTER_SAMPLE_1' ||
    calibration.step === 'CENTER_SAMPLE_2' ||
    calibration.step === 'CENTER_SAMPLE_3' ||
    calibration.step === 'CENTER_SAMPLE_4' ||
    calibration.step === 'RANGE_SWEEP' ||
    calibration.step === 'POST_VERIFY' ||
    calibration.step === 'COMMITTING_NVS';

  const canCalibrate = isConnected && Boolean(verification?.allowHardwareCalibration) && !isRunning;
  const isSampleStep = calibration.step.startsWith('CENTER_SAMPLE_');
  const isGuidedStep = isSampleStep && calibration.mode === 'GUIDED_4_CORNER';

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              One-Click Hardware Stick Calibration
            </h2>
            {calibration.step === 'VOLATILE_READY' && (
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                Active in Volatile RAM
              </span>
            )}
            {calibration.step === 'COMMITTED' && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                Saved Permanently (NVS)
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400">{calibration.prompt}</p>
          <p className="text-[11px] text-zinc-500">{calibration.subtext}</p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {!isRunning && (
            <>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedMode('QUICK_AUTO')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    selectedMode === 'QUICK_AUTO'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Quick Hands-Off (~5s)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMode('GUIDED_4_CORNER')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    selectedMode === 'GUIDED_4_CORNER'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Guided 4-Corner Flick
                </button>
              </div>

              <button
                type="button"
                disabled={!canCalibrate}
                onClick={() => onFullOptimize(selectedMode)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-emerald-400 px-4 py-2 text-xs font-bold text-zinc-950 shadow-sm shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Zap className="h-3.5 w-3.5 fill-current" />
                1-Click Full Optimize
              </button>

              <button
                type="button"
                disabled={!canCalibrate}
                onClick={() => onStartCenter(selectedMode)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 text-cyan-400" />
                Center Only
              </button>

              <button
                type="button"
                disabled={!canCalibrate}
                onClick={onStartRange}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Compass className="h-3.5 w-3.5 text-cyan-400" />
                Range Sweep
              </button>
            </>
          )}

          {isRunning && calibration.step === 'RANGE_SWEEP' && (
            <button
              type="button"
              onClick={onFinishRange}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Finish Range Sweep
            </button>
          )}

          {isSampleStep && (
            <>
              {isGuidedStep && isMock && FLICK_VECTORS[calibration.step] && (
                <button
                  type="button"
                  onClick={() => {
                    const [fx, fy] = FLICK_VECTORS[calibration.step];
                    onMockFlick(fx, fy);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                >
                  Simulate Corner Flick
                </button>
              )}
              <button
                type="button"
                onClick={onManualSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
              >
                Sample Now
              </button>
            </>
          )}

          {isRunning && calibration.step !== 'COMMITTING_NVS' && (
            <button
              type="button"
              onClick={onAbort}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel
            </button>
          )}

          {calibration.canCommitNvs && !isRunning && (
            <button
              type="button"
              onClick={onOpenNvsModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
            >
              <HardDriveDownload className="h-3.5 w-3.5" />
              Save Permanently (NVS)
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      {(isRunning || calibration.progressPct > 0) && (
        <div className="mt-4 space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full transition-all duration-300 ${
                calibration.step === 'ERROR'
                  ? 'bg-rose-500'
                  : calibration.step === 'COMMITTED'
                    ? 'bg-emerald-400'
                    : 'bg-cyan-400'
              }`}
              style={{ width: `${calibration.progressPct}%` }}
            />
          </div>
          {isRunning && (
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin text-cyan-400" />
                {calibration.waitingForFlick
                  ? 'Waiting for corner flick...'
                  : calibration.isSettled
                    ? 'Velocity settled — sampling...'
                    : 'Waiting for sticks to settle...'}
              </span>
              <span className="font-mono-tabular">{calibration.progressPct}%</span>
            </div>
          )}
        </div>
      )}

      {/* Before vs After Scorecard */}
      {calibration.comparison && (
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-zinc-800/80 pt-4 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Left Stick Resting Drift
              </div>
              <div className="mt-0.5 flex items-center gap-2 font-mono-tabular text-xs">
                <span className="text-zinc-400">
                  {(calibration.comparison.before.left.offsetMag * 100).toFixed(2)}%
                </span>
                <ArrowRight className="h-3 w-3 text-zinc-600" />
                <span className="font-semibold text-emerald-400">
                  {(calibration.comparison.after.left.offsetMag * 100).toFixed(2)}%
                </span>
              </div>
            </div>
            <span className="rounded-md bg-emerald-500/10 px-2 py-1 font-mono-tabular text-xs font-semibold text-emerald-300">
              {calibration.comparison.leftImprovementPct >= 0
                ? `-${calibration.comparison.leftImprovementPct}%`
                : `+${Math.abs(calibration.comparison.leftImprovementPct)}%`}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Right Stick Resting Drift
              </div>
              <div className="mt-0.5 flex items-center gap-2 font-mono-tabular text-xs">
                <span className="text-zinc-400">
                  {(calibration.comparison.before.right.offsetMag * 100).toFixed(2)}%
                </span>
                <ArrowRight className="h-3 w-3 text-zinc-600" />
                <span className="font-semibold text-emerald-400">
                  {(calibration.comparison.after.right.offsetMag * 100).toFixed(2)}%
                </span>
              </div>
            </div>
            <span className="rounded-md bg-emerald-500/10 px-2 py-1 font-mono-tabular text-xs font-semibold text-emerald-300">
              {calibration.comparison.rightImprovementPct >= 0
                ? `-${calibration.comparison.rightImprovementPct}%`
                : `+${Math.abs(calibration.comparison.rightImprovementPct)}%`}
            </span>
          </div>
        </div>
      )}

      {/* Safety Footer Note */}
      {isConnected && verification && !verification.allowHardwareCalibration && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{verification.reason}</span>
        </div>
      )}

      {optimizeStatus && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-200">
          {isOptimizing ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}
          <span>{optimizeStatus}</span>
        </div>
      )}

      {calibration.step === 'COMMITTED' && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            NVS flash write complete and flash-mirror re-locked. Your controller now boots with
            this calibration on PS4, PS5, and PC.
          </span>
        </div>
      )}
    </section>
  );
}
