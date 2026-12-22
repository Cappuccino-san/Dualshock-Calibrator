import { useState } from 'react';
import { AlertTriangle, CheckCircle2, HardDriveDownload, Loader2, ShieldCheck, X } from 'lucide-react';
import type { CalibrationComparison, HardwareVerificationResult } from '@ds4-ai/core';

interface NvsCommitModalProps {
  open: boolean;
  verification: HardwareVerificationResult | null;
  comparison: CalibrationComparison | null;
  batteryPct: number | null;
  isCommitting: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function NvsCommitModal({
  open,
  verification,
  comparison,
  batteryPct,
  isCommitting,
  onConfirm,
  onClose,
}: NvsCommitModalProps) {
  const [acknowledged, setAcknowledged] = useState(false);

  if (!open) return null;

  const batteryOk = batteryPct === null || batteryPct >= 20;
  const needsExtraAck = !batteryOk;
  const canConfirm = !isCommitting && (!needsExtraAck || acknowledged);

  const handleConfirm = async () => {
    if (!canConfirm) return;
    await onConfirm();
    setAcknowledged(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <HardDriveDownload className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Save Calibration Permanently (NVS)
              </h3>
              <p className="text-[11px] text-zinc-400">
                Writes to controller flash &amp; auto-locks · Persists on PS4, PS5 &amp; PC
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCommitting}
            className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Pre-Commit Safety Checklist */}
        <div className="mt-5 space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 text-xs">
          <div className="flex items-center gap-2 text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Genuine Sony Controller Verified ({verification?.firmware?.buildDate ?? 'DS4'})
            </span>
          </div>

          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Calibrated Center Ready
              {comparison
                ? ` (L: ${(comparison.before.left.offsetMag * 100).toFixed(1)}% → ${(
                    comparison.after.left.offsetMag * 100
                  ).toFixed(2)}%, R: ${(comparison.before.right.offsetMag * 100).toFixed(1)}% → ${(
                    comparison.after.right.offsetMag * 100
                  ).toFixed(2)}%)`
                : ''}
            </span>
          </div>

          <div
            className={`flex items-center gap-2 ${
              batteryOk ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {batteryOk ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>
              Battery Power Check: {batteryPct !== null ? `${batteryPct}%` : 'USB Powered'}{' '}
              {batteryOk ? '(Safe for flash write)' : '(Low battery — keep USB firmly plugged in)'}
            </span>
          </div>
        </div>

        {needsExtraAck ? (
          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-amber-200">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              disabled={isCommitting}
              className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
            />
            <span>
              Battery is below 20%. I confirm USB is firmly connected and will not unplug during
              the flash write.
            </span>
          </label>
        ) : (
          <p className="mt-4 text-[11px] text-zinc-400">
            Keep USB connected for ~1 second while writing. Flash-mirror automatically re-locks
            immediately after saving.
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isCommitting}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
          >
            Keep Volatile Only
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isCommitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Writing NVS...
              </>
            ) : (
              <>
                <HardDriveDownload className="h-3.5 w-3.5" />
                Confirm &amp; Save Permanently (NVS)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
