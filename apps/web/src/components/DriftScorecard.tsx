import { BrainCircuit, CheckCircle2, RefreshCw } from 'lucide-react';
import type {
  DeadzoneRecommendation,
  DriftArchetype,
  DriftClassification,
  HealthGrade,
  StickFeatures,
} from '@ds4-ai/core';

export interface StickAiSnapshot {
  features: StickFeatures;
  classification: DriftClassification;
  deadzone: DeadzoneRecommendation;
}

interface DriftScorecardProps {
  isConnected: boolean;
  leftAi: StickAiSnapshot | null;
  rightAi: StickAiSnapshot | null;
  onRefreshScan: () => void;
}

const GRADE_STYLES: Record<HealthGrade, string> = {
  'A+': 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  A: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  B: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  C: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  D: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  F: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

const ARCHETYPE_LABELS: Record<DriftArchetype, string> = {
  HEALTHY: 'Healthy',
  STATIC_OFFSET: 'Static Offset',
  SPRING_HYSTERESIS: 'Spring Hysteresis',
  POTENTIOMETER_JITTER: 'Potentiometer Jitter',
  SEVERE_HARDWARE_FAULT: 'Severe Hardware Fault',
};

function StickCard({ title, snap }: { title: string; snap: StickAiSnapshot }) {
  const { features, classification, deadzone } = snap;
  return (
    <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {title}
            </h3>
            <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
              {ARCHETYPE_LABELS[classification.archetype]}
            </span>
            <span className="font-mono-tabular text-[10px] text-zinc-500">
              {Math.round(classification.confidence * 100)}% conf
            </span>
          </div>
          <p className="mt-1 text-sm font-semibold text-zinc-100">{classification.headline}</p>
        </div>

        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border font-mono-tabular text-base font-bold ${
            GRADE_STYLES[classification.healthGrade]
          }`}
          title="Stick Health Grade"
        >
          {classification.healthGrade}
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-zinc-400">{classification.summary}</p>

      {/* Key Feature Strip */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-1.5">
          <div className="text-[10px] text-zinc-500">Offset</div>
          <div className="font-mono-tabular text-xs font-semibold text-zinc-200">
            {(features.offsetMag * 100).toFixed(2)}%
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-1.5">
          <div className="text-[10px] text-zinc-500">99.5% Hull</div>
          <div className="font-mono-tabular text-xs font-semibold text-zinc-200">
            {(features.p99Radius * 100).toFixed(2)}%
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-1.5">
          <div className="text-[10px] text-zinc-500">Jitter RMS</div>
          <div className="font-mono-tabular text-xs font-semibold text-zinc-200">
            {(features.jitterRms * 100).toFixed(2)}%
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-1.5">
          <div className="text-[10px] text-zinc-500">AI Deadzone</div>
          <div className="font-mono-tabular text-xs font-semibold text-cyan-300">
            {(deadzone.radial * 100).toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Action Items */}
      <ul className="mt-3 space-y-1.5 border-t border-zinc-800/70 pt-3">
        {classification.actionItems.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2 text-[11px] text-zinc-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DriftScorecard({
  isConnected,
  leftAi,
  rightAi,
  onRefreshScan,
}: DriftScorecardProps) {
  return (
    <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-400">
            <BrainCircuit className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              AI Drift Diagnostics &amp; Health Scorecard
            </h2>
            <p className="text-xs text-zinc-500">
              14-feature on-device telemetry classifier · identifies offset, hysteresis, jitter &amp;
              wiper wear
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefreshScan}
          disabled={!isConnected}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RefreshCw className="h-3.5 w-3.5 text-violet-400" />
          Re-Analyze Buffer
        </button>
      </div>

      {!isConnected || !leftAi || !rightAi ? (
        <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 px-4 py-8 text-center text-xs text-zinc-500">
          Connect a DualShock 4 or launch the Mock Simulator to run live AI drift classification.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <StickCard title="Left Stick (L3)" snap={leftAi} />
          <StickCard title="Right Stick (R3)" snap={rightAi} />
        </div>
      )}
    </section>
  );
}
