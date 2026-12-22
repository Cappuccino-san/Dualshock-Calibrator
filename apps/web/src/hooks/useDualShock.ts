import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalibrationFsm,
  CircularityTracker,
  MockDs4Device,
  TelemetryRingBuffer,
  WebHidDs4Device,
  isWebHidSupported,
  verifyGenuineDs4,
  type CalibrationMode,
  type CalibrationSnapshot,
  type CircularitySnapshot,
  type DeviceInfo,
  type HardwareVerificationResult,
  type IDS4Device,
  type LiveStickStats,
  type MockDriftPreset,
  type TelemetryFrame,
} from '@ds4-ai/core';

export interface DualShockHudState {
  deviceInfo: DeviceInfo | null;
  verification: HardwareVerificationResult | null;
  latestFrame: TelemetryFrame | null;
  pollingRateHz: number;
  leftStats: LiveStickStats;
  rightStats: LiveStickStats;
  leftCircularity: CircularitySnapshot;
  rightCircularity: CircularitySnapshot;
  calibration: CalibrationSnapshot;
  mockPreset: MockDriftPreset;
  error: string | null;
  webHidSupported: boolean;
}

const EMPTY_STATS: LiveStickStats = {
  meanX: 0,
  meanY: 0,
  offsetMag: 0,
  jitterRms: 0,
  maxRadius: 0,
  sampleCount: 0,
};

const IDLE_CALIBRATION: CalibrationSnapshot = {
  step: 'IDLE',
  mode: 'QUICK_AUTO',
  progressPct: 0,
  prompt: 'Ready for one-click stick calibration.',
  subtext: 'Runs safely in temporary RAM first. Unplug anytime to revert.',
  waitingForFlick: false,
  isSettled: true,
  comparison: null,
  canCommitNvs: false,
  error: null,
};

export function useDualShock() {
  const deviceRef = useRef<IDS4Device | null>(null);
  const fsmRef = useRef<CalibrationFsm | null>(null);
  const fsmUnsubRef = useRef<(() => void) | null>(null);
  const connectingRef = useRef(false);

  const ringRef = useRef(new TelemetryRingBuffer(2500));
  const leftCircRef = useRef(new CircularityTracker());
  const rightCircRef = useRef(new CircularityTracker());
  const latestFrameRef = useRef<TelemetryFrame | null>(null);

  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [verification, setVerification] = useState<HardwareVerificationResult | null>(null);
  const [latestFrame, setLatestFrame] = useState<TelemetryFrame | null>(null);
  const [pollingRateHz, setPollingRateHz] = useState(0);
  const [leftStats, setLeftStats] = useState<LiveStickStats>(EMPTY_STATS);
  const [rightStats, setRightStats] = useState<LiveStickStats>(EMPTY_STATS);
  const [leftCircularity, setLeftCircularity] = useState<CircularitySnapshot>(() =>
    leftCircRef.current.getSnapshot()
  );
  const [rightCircularity, setRightCircularity] = useState<CircularitySnapshot>(() =>
    rightCircRef.current.getSnapshot()
  );
  const [calibration, setCalibration] = useState<CalibrationSnapshot>(IDLE_CALIBRATION);
  const [mockPreset, setMockPresetState] = useState<MockDriftPreset>('STATIC_OFFSET');
  const [error, setError] = useState<string | null>(null);

  const cleanupFsm = useCallback(() => {
    if (fsmRef.current) {
      fsmRef.current.abort();
      fsmRef.current = null;
    }
    if (fsmUnsubRef.current) {
      fsmUnsubRef.current();
      fsmUnsubRef.current = null;
    }
    setCalibration(IDLE_CALIBRATION);
  }, []);

  const detachCurrent = useCallback(async () => {
    cleanupFsm();
    if (deviceRef.current) {
      try {
        await deviceRef.current.disconnect();
      } catch {
        // Ignore disconnect cleanup error
      }
      deviceRef.current = null;
    }
    ringRef.current.clear();
    leftCircRef.current.reset();
    rightCircRef.current.reset();
    latestFrameRef.current = null;

    setDeviceInfo(null);
    setVerification(null);
    setLatestFrame(null);
    setPollingRateHz(0);
    setLeftStats(EMPTY_STATS);
    setRightStats(EMPTY_STATS);
    setLeftCircularity(leftCircRef.current.getSnapshot());
    setRightCircularity(rightCircRef.current.getSnapshot());
  }, [cleanupFsm]);

  const attachDevice = useCallback(
    async (device: IDS4Device, silent = false) => {
      if (connectingRef.current) return;
      connectingRef.current = true;
      setError(null);

      try {
        await detachCurrent();
        const info = await device.connect();
        deviceRef.current = device;
        setDeviceInfo(info);

        device.onInputFrame((frame) => {
          latestFrameRef.current = frame;
          ringRef.current.push(frame);
          leftCircRef.current.record(frame.norm.lx, frame.norm.ly);
          rightCircRef.current.record(frame.norm.rx, frame.norm.ry);
        });

        device.onDisconnect(() => {
          cleanupFsm();
          deviceRef.current = null;
          setDeviceInfo(null);
          setVerification(null);
          setPollingRateHz(0);
        });

        const verifyRes = await verifyGenuineDs4(device);
        setVerification(verifyRes);

        const fsm = new CalibrationFsm(device, verifyRes);
        fsmRef.current = fsm;
        fsmUnsubRef.current = fsm.subscribe((snap) => setCalibration(snap));
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : 'Failed to connect controller.';
          setError(msg);
        }
        await detachCurrent();
      } finally {
        connectingRef.current = false;
      }
    },
    [detachCurrent, cleanupFsm]
  );

  const connectWebHid = useCallback(async () => {
    await attachDevice(new WebHidDs4Device());
  }, [attachDevice]);

  const connectMock = useCallback(
    async (preset: MockDriftPreset = mockPreset) => {
      setMockPresetState(preset);
      await attachDevice(new MockDs4Device({ preset, pollingRateHz: 250 }));
    },
    [attachDevice, mockPreset]
  );

  const changeMockPreset = useCallback((preset: MockDriftPreset) => {
    setMockPresetState(preset);
    if (deviceRef.current instanceof MockDs4Device) {
      deviceRef.current.setPreset(preset);
      ringRef.current.clear();
      leftCircRef.current.reset();
      rightCircRef.current.reset();
      setDeviceInfo(deviceRef.current.getDeviceInfo());
      if (verification) {
        cleanupFsm();
        const fsm = new CalibrationFsm(deviceRef.current, verification);
        fsmRef.current = fsm;
        fsmUnsubRef.current = fsm.subscribe((snap) => setCalibration(snap));
      }
    }
  }, [cleanupFsm, verification]);

  const runMockCircularSweep = useCallback(() => {
    if (deviceRef.current instanceof MockDs4Device) {
      leftCircRef.current.reset();
      rightCircRef.current.reset();
      deviceRef.current.triggerMockCircularSweep(3000);
    }
  }, []);

  const triggerMockCornerFlick = useCallback((x: number, y: number) => {
    if (deviceRef.current instanceof MockDs4Device) {
      deviceRef.current.triggerMockFlick(x, y, 220);
    }
  }, []);

  const resetCircularity = useCallback(() => {
    leftCircRef.current.reset();
    rightCircRef.current.reset();
    setLeftCircularity(leftCircRef.current.getSnapshot());
    setRightCircularity(rightCircRef.current.getSnapshot());
  }, []);

  const clearTelemetryBuffer = useCallback(() => {
    ringRef.current.clear();
  }, []);

  const startCenterCalibration = useCallback(async (mode: CalibrationMode) => {
    if (!fsmRef.current) return null;
    try {
      return await fsmRef.current.runCenterCalibration(mode);
    } catch {
      // Error state is already emitted into calibration snapshot
      return null;
    }
  }, []);

  const startRangeCalibration = useCallback(async () => {
    if (!fsmRef.current) return;
    leftCircRef.current.reset();
    rightCircRef.current.reset();
    try {
      await fsmRef.current.runRangeCalibration();
    } catch {
      // Error state is already emitted into calibration snapshot
    }
  }, []);

  const finishRangeCalibration = useCallback(() => {
    fsmRef.current?.finishRangeSweep();
  }, []);

  const triggerManualSample = useCallback(() => {
    fsmRef.current?.triggerManualSample();
  }, []);

  const abortCalibration = useCallback(() => {
    fsmRef.current?.abort();
  }, []);

  const commitToNvs = useCallback(async () => {
    if (!fsmRef.current) return;
    await fsmRef.current.commitToNvs();
  }, []);

  // Throttle React HUD numeric state updates to ~20 Hz while Canvas reads refs at 60fps
  useEffect(() => {
    if (!deviceInfo?.isConnected) return;
    const id = window.setInterval(() => {
      if (latestFrameRef.current) {
        setLatestFrame(latestFrameRef.current);
      }
      setPollingRateHz(ringRef.current.estimatePollingRateHz(100));
      setLeftStats(ringRef.current.computeStickStats('left', 250));
      setRightStats(ringRef.current.computeStickStats('right', 250));
      setLeftCircularity(leftCircRef.current.getSnapshot());
      setRightCircularity(rightCircRef.current.getSnapshot());
    }, 50);

    return () => window.clearInterval(id);
  }, [deviceInfo?.isConnected]);

  // Auto-reconnect previously authorized DualShock 4 on page load (0 clicks)
  useEffect(() => {
    if (!isWebHidSupported() || deviceRef.current || connectingRef.current) return;
    const autoDev = new WebHidDs4Device({ autoReconnectOnly: true });
    void attachDevice(autoDev, true);
  }, [attachDevice]);

  useEffect(() => {
    return () => {
      fsmRef.current?.abort();
      if (deviceRef.current) {
        void deviceRef.current.disconnect();
      }
    };
  }, []);

  const state: DualShockHudState = {
    deviceInfo,
    verification,
    latestFrame,
    pollingRateHz,
    leftStats,
    rightStats,
    leftCircularity,
    rightCircularity,
    calibration,
    mockPreset,
    error,
    webHidSupported: isWebHidSupported(),
  };

  return {
    state,
    refs: {
      ringRef,
      leftCircRef,
      rightCircRef,
      latestFrameRef,
    },
    actions: {
      connectWebHid,
      connectMock,
      disconnect: detachCurrent,
      changeMockPreset,
      runMockCircularSweep,
      triggerMockCornerFlick,
      resetCircularity,
      clearTelemetryBuffer,
      startCenterCalibration,
      startRangeCalibration,
      finishRangeCalibration,
      triggerManualSample,
      abortCalibration,
      commitToNvs,
    },
  };
}
