import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Compass, RotateCcw, Usb } from 'lucide-react';
import {
  buildDiagnosticSnapshot,
  classifyStickDrift,
  computeOptimalDeadzone,
  extractStickFeatures,
  generateDs4WindowsXml,
  type CalibrationMode,
} from '@ds4-ai/core';
import { DeadzoneLab } from './components/DeadzoneLab';
import { DeviceHeader } from './components/DeviceHeader';
import { DriftScorecard, type StickAiSnapshot } from './components/DriftScorecard';
import { ExportAndHistoryPanel } from './components/ExportAndHistoryPanel';
import { NvsCommitModal } from './components/NvsCommitModal';
import { OneClickWizard } from './components/OneClickWizard';
import { StickScopeCanvas } from './components/StickScopeCanvas';
import { useDualShock } from './hooks/useDualShock';
import { downloadTextFile, saveDriftHistoryEntry } from './utils/driftHistory';

export default function App() {
  const { state, refs, actions } = useDualShock();
  const [nvsModalOpen, setNvsModalOpen] = useState(false);
  const [leftAi, setLeftAi] = useState<StickAiSnapshot | null>(null);
  const [rightAi, setRightAi] = useState<StickAiSnapshot | null>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizeStatus, setOptimizeStatus] = useState<string | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);

  const isConnected = Boolean(state.deviceInfo?.isConnected);
  const isMock = state.deviceInfo?.transport === 'mock';

  const runAiAnalysis = useCallback((): { left: StickAiSnapshot; right: StickAiSnapshot } | null => {
    const frames = refs.ringRef.current.getRecent(500);
    if (frames.length < 15) return null;

    const lFeat = extractStickFeatures(frames, 'left', refs.leftCircRef.current.getSnapshot());
    const rFeat = extractStickFeatures(frames, 'right', refs.rightCircRef.current.getSnapshot());

    const nextLeft: StickAiSnapshot = {
      features: lFeat,
      classification: classifyStickDrift(lFeat),
      deadzone: computeOptimalDeadzone(lFeat, 'balanced'),
    };
    const nextRight: StickAiSnapshot = {
      features: rFeat,
      classification: classifyStickDrift(rFeat),
      deadzone: computeOptimalDeadzone(rFeat, 'balanced'),
    };

    setLeftAi(nextLeft);
    setRightAi(nextRight);
    return { left: nextLeft, right: nextRight };
  }, [refs]);

  const handleFullOptimize = useCallback(
    async (mode: CalibrationMode) => {
      if (!state.deviceInfo) return;
      setIsOptimizing(true);
      setOptimizeStatus('Step 1/3: Running hardware center calibration in volatile RAM...');

      try {
        const comparison = await actions.startCenterCalibration(mode);
        if (!comparison) {
          setOptimizeStatus(null);
          return;
        }

        setOptimizeStatus('Step 2/3: Flushing old telemetry & scanning fresh post-calibration drift...');
        actions.clearTelemetryBuffer();
        await new Promise((r) => window.setTimeout(r, 1600));

        const aiResult = runAiAnalysis();
        if (!aiResult) {
          setOptimizeStatus('Hardware calibrated! Waiting for enough frames to export profile.');
          return;
        }

        setOptimizeStatus('Step 3/3: Logging drift history & exporting JSON + DS4Windows XML...');
        const { left, right } = aiResult;

        saveDriftHistoryEntry({
          controllerLabel: state.deviceInfo.productName,
          preset: 'balanced',
          leftGrade: left.classification.healthGrade,
          rightGrade: right.classification.healthGrade,
          leftDriftPct: Number((left.features.offsetMag * 100).toFixed(2)),
          rightDriftPct: Number((right.features.offsetMag * 100).toFixed(2)),
          leftArchetype: left.classification.archetype,
          rightArchetype: right.classification.archetype,
          leftDeadzonePct: Number((left.deadzone.radial * 100).toFixed(1)),
          rightDeadzonePct: Number((right.deadzone.radial * 100).toFixed(1)),
          nvsCommitted: false,
        });
        setHistoryRevision((v) => v + 1);

        const snap = buildDiagnosticSnapshot({
          deviceInfo: state.deviceInfo,
          verification: state.verification,
          preset: 'balanced',
          left,
          right,
          calibrationComparison: comparison,
        });
        const stamp = new Date().toISOString().slice(0, 10);
        downloadTextFile(
          `ds4_diagnostic_${stamp}.json`,
          JSON.stringify(snap, null, 2),
          'application/json;charset=utf-8'
        );

        const xml = generateDs4WindowsXml({
          profileName: 'DualShock_AI_Calibrated',
          controllerModel: state.deviceInfo.productName,
          leftDeadzone: left.deadzone,
          rightDeadzone: right.deadzone,
          leftClassification: left.classification,
          rightClassification: right.classification,
          deadzoneShape: 'radial',
        });
        window.setTimeout(() => {
          downloadTextFile(
            'DualShock_AI_Calibrated_balanced.xml',
            xml,
            'application/xml;charset=utf-8'
          );
        }, 300);

        setOptimizeStatus(
          `Full Optimize complete! Left ${left.classification.healthGrade} (DZ ${(left.deadzone.radial * 100).toFixed(1)}%) · Right ${right.classification.healthGrade} (DZ ${(right.deadzone.radial * 100).toFixed(1)}%) — History logged & JSON/XML downloaded.`
        );

        // Immediately surface the 1-click Permanent NVS Save confirmation card
        if (state.verification?.allowHardwareCalibration) {
          setNvsModalOpen(true);
        }
      } finally {
        setIsOptimizing(false);
      }
    },
    [actions, runAiAnalysis, state.deviceInfo, state.verification]
  );

  useEffect(() => {
    if (!isConnected) {
      setLeftAi(null);
      setRightAi(null);
      setOptimizeStatus(null);
      return;
    }
    const id = window.setInterval(() => {
      runAiAnalysis();
    }, 1000);
    return () => window.clearInterval(id);
  }, [isConnected, runAiAnalysis]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <DeviceHeader
        deviceInfo={state.deviceInfo}
        verification={state.verification}
        pollingRateHz={state.pollingRateHz}
        batteryPct={state.latestFrame?.batteryPct ?? null}
        usbCharging={state.latestFrame?.usbCharging ?? false}
        mockPreset={state.mockPreset}
        webHidSupported={state.webHidSupported}
        onConnectWebHid={actions.connectWebHid}
        onConnectMock={actions.connectMock}
        onChangeMockPreset={actions.changeMockPreset}
        onDisconnect={actions.disconnect}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-5 py-6">
        {/* Error Banner */}
        {state.error && (
          <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold">Connection Error</p>
              <p className="mt-0.5 text-rose-300/90">{state.error}</p>
            </div>
          </div>
        )}

        {/* WebHID Browser Notice */}
        {!state.webHidSupported && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <Usb className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">WebHID API Unavailable in This Browser</p>
              <p className="mt-0.5 text-amber-300/90">
                To calibrate a physical PlayStation 4 controller over USB, open this app in desktop
                Chrome, Edge, or Opera. You can still test the full calibration wizard, AI drift
                classifier, Deadzone Lab, and exporters right now using the Mock Simulator.
              </p>
            </div>
          </div>
        )}

        {/* Phase 2: One-Click Hardware Calibration Wizard */}
        <OneClickWizard
          isConnected={isConnected}
          isMock={isMock}
          verification={state.verification}
          calibration={state.calibration}
          isOptimizing={isOptimizing}
          optimizeStatus={optimizeStatus}
          onFullOptimize={(mode) => void handleFullOptimize(mode)}
          onStartCenter={(mode) => void actions.startCenterCalibration(mode)}
          onStartRange={() => void actions.startRangeCalibration()}
          onFinishRange={actions.finishRangeCalibration}
          onManualSample={actions.triggerManualSample}
          onMockFlick={actions.triggerMockCornerFlick}
          onAbort={actions.abortCalibration}
          onOpenNvsModal={() => setNvsModalOpen(true)}
        />

        {/* Scope Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-2.5">
          <div className="text-xs text-zinc-400">
            {isConnected
              ? state.verification?.reason ?? 'Streaming 250 Hz raw stick telemetry...'
              : 'Connect a DualShock 4 via USB or launch the Mock Simulator to inspect live 10x drift telemetry.'}
          </div>

          <div className="flex items-center gap-2">
            {isMock && (
              <button
                type="button"
                onClick={actions.runMockCircularSweep}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20"
              >
                <Compass className="h-3.5 w-3.5" />
                Simulate 360° Sweep
              </button>
            )}
            <button
              type="button"
              onClick={actions.resetCircularity}
              disabled={!isConnected}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Circularity
            </button>
          </div>
        </div>

        {/* Phase 1: Dual Stick Scopes */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <StickScopeCanvas
            stick="left"
            label="Left Analog Stick (L3)"
            isConnected={isConnected}
            latestFrame={state.latestFrame}
            stats={state.leftStats}
            circularity={state.leftCircularity}
            ringRef={refs.ringRef}
            circRef={refs.leftCircRef}
            latestFrameRef={refs.latestFrameRef}
          />
          <StickScopeCanvas
            stick="right"
            label="Right Analog Stick (R3)"
            isConnected={isConnected}
            latestFrame={state.latestFrame}
            stats={state.rightStats}
            circularity={state.rightCircularity}
            ringRef={refs.ringRef}
            circRef={refs.rightCircRef}
            latestFrameRef={refs.latestFrameRef}
          />
        </div>

        {/* Phase 3: AI Drift Diagnostics Scorecard */}
        <DriftScorecard
          isConnected={isConnected}
          leftAi={leftAi}
          rightAi={rightAi}
          onRefreshScan={runAiAnalysis}
        />

        {/* Phase 4: AI Deadzone Optimizer & Live Filter Lab */}
        <DeadzoneLab
          isConnected={isConnected}
          leftFeatures={leftAi?.features ?? null}
          rightFeatures={rightAi?.features ?? null}
          latestFrameRef={refs.latestFrameRef}
        />

        {/* Phase 5: Profile Exporters & Drift History */}
        <ExportAndHistoryPanel
          isConnected={isConnected}
          deviceInfo={state.deviceInfo}
          verification={state.verification}
          leftAi={leftAi}
          rightAi={rightAi}
          calibrationComparison={state.calibration.comparison}
          nvsCommitted={state.calibration.step === 'COMMITTED'}
          historyRevision={historyRevision}
        />
      </main>

      <NvsCommitModal
        open={nvsModalOpen}
        verification={state.verification}
        comparison={state.calibration.comparison}
        batteryPct={state.latestFrame?.batteryPct ?? null}
        isCommitting={state.calibration.step === 'COMMITTING_NVS'}
        onConfirm={actions.commitToNvs}
        onClose={() => setNvsModalOpen(false)}
      />
    </div>
  );
}
