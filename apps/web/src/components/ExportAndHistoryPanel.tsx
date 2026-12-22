import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  History,
  Trash2,
} from 'lucide-react';
import {
  buildDiagnosticSnapshot,
  buildSteamInputGuide,
  computeOptimalDeadzone,
  generateDs4WindowsXml,
  type CalibrationComparison,
  type DeviceInfo,
  type HardwareVerificationResult,
  type MarginPreset,
} from '@ds4-ai/core';
import type { StickAiSnapshot } from './DriftScorecard';
import {
  clearDriftHistory,
  deleteDriftHistoryEntry,
  downloadTextFile,
  loadDriftHistory,
  saveDriftHistoryEntry,
  type DriftHistoryEntry,
} from '../utils/driftHistory';

interface ExportAndHistoryPanelProps {
  isConnected: boolean;
  deviceInfo: DeviceInfo | null;
  verification: HardwareVerificationResult | null;
  leftAi: StickAiSnapshot | null;
  rightAi: StickAiSnapshot | null;
  calibrationComparison: CalibrationComparison | null;
  nvsCommitted: boolean;
  historyRevision?: number;
}

export function ExportAndHistoryPanel({
  isConnected,
  deviceInfo,
  verification,
  leftAi,
  rightAi,
  calibrationComparison,
  nvsCommitted,
  historyRevision = 0,
}: ExportAndHistoryPanelProps) {
  const [exportPreset, setExportPreset] = useState<MarginPreset>('balanced');
  const [profileName, setProfileName] = useState('DualShock_AI_Calibrated');
  const [copiedSteam, setCopiedSteam] = useState(false);
  const [history, setHistory] = useState<DriftHistoryEntry[]>(() => loadDriftHistory());

  useEffect(() => {
    setHistory(loadDriftHistory());
  }, [historyRevision]);

  const canExport = isConnected && Boolean(deviceInfo) && Boolean(leftAi) && Boolean(rightAi);

  const handleDownloadDs4Windows = () => {
    if (!canExport || !deviceInfo || !leftAi || !rightAi) return;
    const leftDz = computeOptimalDeadzone(leftAi.features, exportPreset);
    const rightDz = computeOptimalDeadzone(rightAi.features, exportPreset);
    const xml = generateDs4WindowsXml({
      profileName,
      controllerModel: deviceInfo.productName,
      leftDeadzone: leftDz,
      rightDeadzone: rightDz,
      leftClassification: leftAi.classification,
      rightClassification: rightAi.classification,
      deadzoneShape: 'radial',
    });
    const safeFile = (profileName.trim() || 'DualShock_AI').replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadTextFile(`${safeFile}_${exportPreset}.xml`, xml, 'application/xml;charset=utf-8');
  };

  const handleCopySteamGuide = () => {
    if (!canExport || !leftAi || !rightAi) return;
    const leftDz = computeOptimalDeadzone(leftAi.features, exportPreset);
    const rightDz = computeOptimalDeadzone(rightAi.features, exportPreset);
    const guide = buildSteamInputGuide(leftDz, rightDz);
    void navigator.clipboard.writeText(guide);
    setCopiedSteam(true);
    window.setTimeout(() => setCopiedSteam(false), 1800);
  };

  const handleDownloadJson = () => {
    if (!canExport || !deviceInfo || !leftAi || !rightAi) return;
    const leftDz = computeOptimalDeadzone(leftAi.features, exportPreset);
    const rightDz = computeOptimalDeadzone(rightAi.features, exportPreset);
    const snap = buildDiagnosticSnapshot({
      deviceInfo,
      verification,
      preset: exportPreset,
      left: { ...leftAi, deadzone: leftDz },
      right: { ...rightAi, deadzone: rightDz },
      calibrationComparison,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `ds4_diagnostic_${stamp}.json`,
      JSON.stringify(snap, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleSaveHistory = () => {
    if (!canExport || !deviceInfo || !leftAi || !rightAi) return;
    const leftDz = computeOptimalDeadzone(leftAi.features, exportPreset);
    const rightDz = computeOptimalDeadzone(rightAi.features, exportPreset);
    const updated = saveDriftHistoryEntry({
      controllerLabel: deviceInfo.productName,
      preset: exportPreset,
      leftGrade: leftAi.classification.healthGrade,
      rightGrade: rightAi.classification.healthGrade,
      leftDriftPct: Number((leftAi.features.offsetMag * 100).toFixed(2)),
      rightDriftPct: Number((rightAi.features.offsetMag * 100).toFixed(2)),
      leftArchetype: leftAi.classification.archetype,
      rightArchetype: rightAi.classification.archetype,
      leftDeadzonePct: Number((leftDz.radial * 100).toFixed(1)),
      rightDeadzonePct: Number((rightDz.radial * 100).toFixed(1)),
      nvsCommitted,
    });
    setHistory(updated);
  };

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-5">
      {/* Export Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
            <Download className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Profile Exporters &amp; Drift History Tracker
            </h2>
            <p className="text-xs text-zinc-500">
              Export ready-to-import DS4Windows XML, Steam Input values, or JSON diagnostics
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            placeholder="Profile name"
            className="w-44 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-cyan-500/50 focus:outline-none"
          />

          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
            {(['competitive', 'balanced', 'safe'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setExportPreset(p)}
                className={`rounded-md px-2 py-1 font-medium capitalize transition ${
                  exportPreset === p
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          disabled={!canExport}
          onClick={handleDownloadDs4Windows}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3.5 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FileCode2 className="h-4 w-4" />
          Download DS4Windows (.xml)
        </button>

        <button
          type="button"
          disabled={!canExport}
          onClick={handleCopySteamGuide}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {copiedSteam ? (
            <>
              <Check className="h-4 w-4 text-emerald-400" />
              Copied Steam Guide!
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-cyan-400" />
              Copy Steam Input Guide
            </>
          )}
        </button>

        <button
          type="button"
          disabled={!canExport}
          onClick={handleDownloadJson}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FileJson className="h-4 w-4 text-violet-400" />
          Download JSON Snapshot
        </button>

        <button
          type="button"
          disabled={!canExport}
          onClick={handleSaveHistory}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <BookmarkPlus className="h-4 w-4" />
          Log to Drift History
        </button>
      </div>

      {/* Drift History Table */}
      <div className="border-t border-zinc-800/80 pt-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
            <History className="h-3.5 w-3.5 text-zinc-400" />
            <span>Saved Drift History ({history.length})</span>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setHistory(clearDriftHistory())}
              className="text-[11px] text-zinc-500 transition hover:text-rose-400"
            >
              Clear All
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 px-4 py-5 text-center text-xs text-zinc-500">
            No sessions logged yet. Click &ldquo;Log to Drift History&rdquo; to track potentiometer
            wear over time.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-800/80">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/80 text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Controller</th>
                  <th className="px-3 py-2">Left (Grade / Drift / DZ)</th>
                  <th className="px-3 py-2">Right (Grade / Drift / DZ)</th>
                  <th className="px-3 py-2">NVS</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 bg-zinc-950/40 font-mono-tabular">
                {history.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-900/50">
                    <td className="whitespace-nowrap px-3 py-2 text-[11px] text-zinc-400">
                      {new Date(entry.timestampIso).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 font-sans text-zinc-200">{entry.controllerLabel}</td>
                    <td className="px-3 py-2 text-zinc-300">
                      <span className="font-semibold text-cyan-300">{entry.leftGrade}</span> ·{' '}
                      {entry.leftDriftPct.toFixed(2)}% · DZ {entry.leftDeadzonePct.toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-zinc-300">
                      <span className="font-semibold text-cyan-300">{entry.rightGrade}</span> ·{' '}
                      {entry.rightDriftPct.toFixed(2)}% · DZ {entry.rightDeadzonePct.toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      {entry.nvsCommitted ? (
                        <span className="text-emerald-400">Saved</span>
                      ) : (
                        <span className="text-zinc-500">Volatile</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setHistory(deleteDriftHistoryEntry(entry.id))}
                        className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-rose-400"
                        title="Delete entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
