import {
  Activity,
  BatteryCharging,
  Cpu,
  Gamepad2,
  Plug,
  Power,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  formatHexId,
  type DeviceInfo,
  type HardwareVerificationResult,
  type MockDriftPreset,
} from '@ds4-ai/core';

interface DeviceHeaderProps {
  deviceInfo: DeviceInfo | null;
  verification: HardwareVerificationResult | null;
  pollingRateHz: number;
  batteryPct: number | null;
  usbCharging: boolean;
  mockPreset: MockDriftPreset;
  webHidSupported: boolean;
  onConnectWebHid: () => void;
  onConnectMock: (preset: MockDriftPreset) => void;
  onChangeMockPreset: (preset: MockDriftPreset) => void;
  onDisconnect: () => void;
}

const PRESET_LABELS: Record<MockDriftPreset, string> = {
  HEALTHY: 'Healthy Stick',
  STATIC_OFFSET: 'Static Drift (+0.08, -0.05)',
  SPRING_HYSTERESIS: 'Spring Hysteresis',
  POTENTIOMETER_JITTER: 'Potentiometer Jitter',
  SEVERE_FAULT: 'Severe Wiper Fault',
};

export function DeviceHeader({
  deviceInfo,
  verification,
  pollingRateHz,
  batteryPct,
  usbCharging,
  mockPreset,
  webHidSupported,
  onConnectWebHid,
  onConnectMock,
  onChangeMockPreset,
  onDisconnect,
}: DeviceHeaderProps) {
  const isConnected = Boolean(deviceInfo?.isConnected);
  const isMock = deviceInfo?.transport === 'mock';

  return (
    <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
            <Gamepad2 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                DualShock AI Calibrator
              </h1>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-cyan-400">
                v1.1
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              WebHID Hardware Calibration (DS4 &amp; DualSense) &amp; 10x Drift Telemetry Lab
            </p>
          </div>
        </div>

        {/* Live Telemetry Pills */}
        {isConnected && deviceInfo && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 font-mono-tabular text-zinc-300">
              <Cpu className="h-3.5 w-3.5 text-zinc-400" />
              <span>
                {formatHexId(deviceInfo.vendorId)}:{formatHexId(deviceInfo.productId)}
              </span>
              {verification?.firmware?.buildDate && (
                <span className="text-zinc-500">· {verification.firmware.buildDate}</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 font-mono-tabular text-zinc-300">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              <span>{pollingRateHz} Hz</span>
            </div>

            {batteryPct !== null && (
              <div className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 font-mono-tabular text-zinc-300">
                <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
                <span>
                  {batteryPct}%{usbCharging ? ' USB' : ''}
                </span>
              </div>
            )}

            {verification && (
              <div
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium ${
                  verification.allowHardwareCalibration
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
                title={verification.reason}
              >
                {verification.allowHardwareCalibration ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                <span>
                  {verification.allowHardwareCalibration
                    ? verification.status === 'GENUINE_DUALSENSE'
                      ? 'Genuine Sony DualSense'
                      : 'Genuine Sony DS4'
                    : 'Read-Only / Clone'}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Connection Controls */}
        <div className="flex items-center gap-2">
          {isMock && (
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1">
              <Sliders className="h-3.5 w-3.5 text-zinc-400" />
              <select
                value={mockPreset}
                onChange={(e) => onChangeMockPreset(e.target.value as MockDriftPreset)}
                className="bg-transparent text-xs text-zinc-200 focus:outline-none"
                aria-label="Mock Drift Preset"
              >
                {(Object.keys(PRESET_LABELS) as MockDriftPreset[]).map((key) => (
                  <option key={key} value={key} className="bg-zinc-900 text-zinc-100">
                    {PRESET_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isConnected ? (
            <>
              <button
                type="button"
                onClick={onConnectWebHid}
                disabled={!webHidSupported}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plug className="h-3.5 w-3.5" />
                Connect DS4 / DualSense
              </button>
              <button
                type="button"
                onClick={() => onConnectMock(mockPreset)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800"
              >
                Launch Mock Simulator
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <Power className="h-3.5 w-3.5" />
              Disconnect
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
