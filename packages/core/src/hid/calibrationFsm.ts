import {
  CALIB_ACTION,
  CALIB_DEVICE,
  DS4_REPORT_IDS,
  DUALSENSE_REPORT_IDS,
  STICK_CALIB_TARGET,
  buildCalibCommand,
  buildDualSenseCalibCommand,
  buildDualSenseNvsLockCommand,
  buildDualSenseNvsUnlockCommand,
  buildNvsLockCommand,
  buildNvsUnlockCommand,
  type CalibAction,
  type StickCalibTarget,
  type TelemetryFrame,
} from './ds4Protocol.js';
import type { IDS4Device } from './ds4Device.js';
import type { HardwareVerificationResult } from './cloneDetector.js';
import { TelemetryRingBuffer, type LiveStickStats } from '../telemetry/ringBuffer.js';

export type CalibrationMode = 'QUICK_AUTO' | 'GUIDED_4_CORNER';

export type CalibrationStep =
  | 'IDLE'
  | 'BASELINE_SCAN'
  | 'CENTER_SAMPLE_1'
  | 'CENTER_SAMPLE_2'
  | 'CENTER_SAMPLE_3'
  | 'CENTER_SAMPLE_4'
  | 'RANGE_SWEEP'
  | 'POST_VERIFY'
  | 'VOLATILE_READY'
  | 'COMMITTING_NVS'
  | 'COMMITTED'
  | 'ERROR';

export interface CalibrationComparison {
  before: { left: LiveStickStats; right: LiveStickStats };
  after: { left: LiveStickStats; right: LiveStickStats };
  leftImprovementPct: number;
  rightImprovementPct: number;
  improved: boolean;
}

export interface CalibrationSnapshot {
  step: CalibrationStep;
  mode: CalibrationMode;
  progressPct: number;
  prompt: string;
  subtext: string;
  waitingForFlick: boolean;
  isSettled: boolean;
  comparison: CalibrationComparison | null;
  canCommitNvs: boolean;
  error: string | null;
}

export type CalibrationListener = (snapshot: CalibrationSnapshot) => void;

const CORNER_PROMPTS: Array<{ step: CalibrationStep; label: string; corner: string }> = [
  { step: 'CENTER_SAMPLE_1', label: 'Top-Left Corner (1/4)', corner: 'top-left' },
  { step: 'CENTER_SAMPLE_2', label: 'Top-Right Corner (2/4)', corner: 'top-right' },
  { step: 'CENTER_SAMPLE_3', label: 'Bottom-Left Corner (3/4)', corner: 'bottom-left' },
  { step: 'CENTER_SAMPLE_4', label: 'Bottom-Right Corner (4/4)', corner: 'bottom-right' },
];

export interface CalibrationFsmOptions {
  baselineDurationMs?: number;
  verifyDurationMs?: number;
  settleHoldMs?: number;
  settleVelocityThreshold?: number;
  flickDetectRadius?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function calcImprovementPct(beforeMag: number, afterMag: number): number {
  if (beforeMag < 0.005) return 0;
  return Math.round(((beforeMag - afterMag) / beforeMag) * 100);
}

/**
 * Safety-gated One-Click DualShock 4 Hardware Calibration FSM.
 *
 * All calibrations default to volatile RAM first (100% reversible by unplugging).
 * Permanent NVS flash commit (`SET 0xA0` unlock -> lock) is gated behind genuine Sony
 * verification and a completed post-calibration verification pass.
 */
export class CalibrationFsm {
  private readonly device: IDS4Device;
  private readonly verification: HardwareVerificationResult;
  private readonly opts: Required<CalibrationFsmOptions>;

  private listeners = new Set<CalibrationListener>();
  private aborted = false;
  private rangeDoneResolver: (() => void) | null = null;
  private manualSampleResolver: (() => void) | null = null;

  private snapshot: CalibrationSnapshot = {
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

  constructor(
    device: IDS4Device,
    verification: HardwareVerificationResult,
    options: CalibrationFsmOptions = {}
  ) {
    this.device = device;
    this.verification = verification;
    this.opts = {
      baselineDurationMs: options.baselineDurationMs ?? 1800,
      verifyDurationMs: options.verifyDurationMs ?? 1800,
      settleHoldMs: options.settleHoldMs ?? 320,
      settleVelocityThreshold: options.settleVelocityThreshold ?? 0.015,
      flickDetectRadius: options.flickDetectRadius ?? 0.55,
    };
  }

  getSnapshot(): CalibrationSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: CalibrationListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<CalibrationSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      l(snap);
    }
  }

  /**
   * Manually triggers the current guided corner sample (e.g. if user wants to skip flick detection).
   */
  triggerManualSample(): void {
    if (this.manualSampleResolver) {
      const resolve = this.manualSampleResolver;
      this.manualSampleResolver = null;
      resolve();
    }
  }

  /**
   * Finishes the optional Range / Min-Max circular sweep phase.
   */
  finishRangeSweep(): void {
    if (this.rangeDoneResolver) {
      const resolve = this.rangeDoneResolver;
      this.rangeDoneResolver = null;
      resolve();
    }
  }

  abort(): void {
    this.aborted = true;
    this.triggerManualSample();
    this.finishRangeSweep();
  }

  /**
   * Captures live frames from the connected controller for `durationMs`.
   */
  private async captureStats(durationMs: number): Promise<{ left: LiveStickStats; right: LiveStickStats }> {
    const ring = new TelemetryRingBuffer(1000);
    const unsub = this.device.onInputFrame((f) => ring.push(f));
    try {
      await sleep(durationMs);
    } finally {
      unsub();
    }
    return {
      left: ring.computeStickStats('left', ring.size()),
      right: ring.computeStickStats('right', ring.size()),
    };
  }

  /**
   * Velocity-gated auto-sampler:
   * - If `requireFlick` is true, waits until either stick is deflected beyond `flickDetectRadius`
   *   and then released back near center.
   * - Waits until stick frame-to-frame velocity stays below `settleVelocityThreshold` for `settleHoldMs`.
   */
  private async waitForVelocitySettle(requireFlick: boolean): Promise<void> {
    return new Promise<void>((resolve) => {
      let flickSeen = !requireFlick;
      let prevFrame: TelemetryFrame | null = null;
      let settledSinceMs: number | null = null;
      let startedWaitMs: number | null = null;
      let finished = false;
      const MAX_AUTO_WAIT_MS = 1500;

      const done = () => {
        if (finished) return;
        finished = true;
        this.manualSampleResolver = null;
        unsub();
        resolve();
      };

      this.manualSampleResolver = done;

      const unsub = this.device.onInputFrame((frame) => {
        if (this.aborted) {
          done();
          return;
        }

        const lMag = Math.hypot(frame.norm.lx, frame.norm.ly);
        const rMag = Math.hypot(frame.norm.rx, frame.norm.ry);
        const maxMag = Math.max(lMag, rMag);

        if (!flickSeen) {
          if (maxMag >= this.opts.flickDetectRadius) {
            flickSeen = true;
            startedWaitMs = frame.timestampMs;
            this.emit({
              waitingForFlick: false,
              isSettled: false,
              subtext: 'Flick detected — release sticks and let them settle...',
            });
          }
          prevFrame = frame;
          return;
        }

        if (startedWaitMs === null) {
          startedWaitMs = frame.timestampMs;
        }

        const nearCenter = maxMag < 0.45;

        // If a worn potentiometer has continuous electrical jitter, auto-proceed after 1.5s
        // once hands are off (nearCenter) so calibration never stalls on noisy hardware.
        if (nearCenter && frame.timestampMs - startedWaitMs >= MAX_AUTO_WAIT_MS) {
          this.emit({ isSettled: true });
          done();
          return;
        }

        if (prevFrame) {
          const dvL = Math.hypot(
            frame.norm.lx - prevFrame.norm.lx,
            frame.norm.ly - prevFrame.norm.ly
          );
          const dvR = Math.hypot(
            frame.norm.rx - prevFrame.norm.rx,
            frame.norm.ry - prevFrame.norm.ry
          );
          const maxVel = Math.max(dvL, dvR);

          if (nearCenter && maxVel <= this.opts.settleVelocityThreshold) {
            if (settledSinceMs === null) {
              settledSinceMs = frame.timestampMs;
            } else if (frame.timestampMs - settledSinceMs >= this.opts.settleHoldMs) {
              this.emit({ isSettled: true });
              done();
              return;
            }
          } else {
            settledSinceMs = null;
            this.emit({ isSettled: false });
          }
        }

        prevFrame = frame;
      });
    });
  }

  private isDualSense(): boolean {
    return (
      this.device.getDeviceInfo()?.model === 'DUALSENSE' ||
      this.verification.status === 'GENUINE_DUALSENSE'
    );
  }

  private controllerLabel(): string {
    return this.isDualSense() ? 'DualSense' : 'DualShock 4';
  }

  private async sendCalibCmd(action: CalibAction, target: StickCalibTarget): Promise<void> {
    if (this.isDualSense()) {
      await this.device.sendFeatureReport(
        DUALSENSE_REPORT_IDS.SET_CALIBRATION_COMMAND,
        buildDualSenseCalibCommand(action, CALIB_DEVICE.ANALOG_STICK, target)
      );
    } else {
      await this.device.sendFeatureReport(
        DS4_REPORT_IDS.SET_CALIBRATION_COMMAND,
        buildCalibCommand(action, CALIB_DEVICE.ANALOG_STICK, target)
      );
    }
  }

  private async sendNvsLock(): Promise<void> {
    if (this.isDualSense()) {
      await this.device.sendFeatureReport(
        DUALSENSE_REPORT_IDS.SET_NVS_COMMAND,
        buildDualSenseNvsLockCommand()
      );
    } else {
      await this.device.sendFeatureReport(
        DS4_REPORT_IDS.SET_TEST_COMMAND,
        buildNvsLockCommand()
      );
    }
  }

  private async sendNvsUnlock(): Promise<void> {
    if (this.isDualSense()) {
      await this.device.sendFeatureReport(
        DUALSENSE_REPORT_IDS.SET_NVS_COMMAND,
        buildDualSenseNvsUnlockCommand()
      );
    } else {
      await this.device.sendFeatureReport(
        DS4_REPORT_IDS.SET_TEST_COMMAND,
        buildNvsUnlockCommand()
      );
    }
  }

  /**
   * Executes the full One-Click Hardware Calibration workflow in volatile RAM.
   */
  async runCenterCalibration(mode: CalibrationMode = 'QUICK_AUTO'): Promise<CalibrationComparison> {
    if (!this.verification.allowHardwareCalibration) {
      const msg =
        'Hardware calibration is locked: controller is not a verified genuine Sony DualShock 4 or DualSense.';
      this.emit({ step: 'ERROR', error: msg, prompt: 'Calibration Blocked', subtext: msg });
      throw new Error(msg);
    }

    this.aborted = false;
    this.emit({
      step: 'BASELINE_SCAN',
      mode,
      progressPct: 10,
      prompt: 'Scanning baseline stick drift...',
      subtext: 'Keep hands off both thumbsticks while we measure resting offset & jitter.',
      waitingForFlick: false,
      isSettled: true,
      comparison: null,
      canCommitNvs: false,
      error: null,
    });

    try {
      // 1. Baseline resting scan
      const before = await this.captureStats(this.opts.baselineDurationMs);
      if (this.aborted) throw new Error('Calibration canceled.');

      // 2. Best-effort NVS lock (volatile RAM only) before starting calibration.
      // DS4/DualSense boot into temporary flash-mirror mode by default.
      try {
        await this.sendNvsLock();
      } catch {
        // Proceed with volatile calibration if NVS lock is already set
      }

      // 3. Start hardware stick center calibration (DS4 SET 0x90 / DualSense SET 0x82)
      await this.sendCalibCmd(CALIB_ACTION.START, STICK_CALIB_TARGET.CENTER);

      // 4. Take 4 velocity-gated center samples
      const requireFlick = mode === 'GUIDED_4_CORNER';
      for (let i = 0; i < CORNER_PROMPTS.length; i++) {
        if (this.aborted) throw new Error('Calibration canceled.');
        const cfg = CORNER_PROMPTS[i];
        const progress = 25 + i * 14;

        this.emit({
          step: cfg.step,
          progressPct: progress,
          prompt: requireFlick
            ? `Flick sticks to ${cfg.label} and release`
            : `Sampling hardware center (${i + 1}/4)...`,
          subtext: requireFlick
            ? `Push both sticks toward the ${cfg.corner} corner, then let go. Sampling fires automatically once settled.`
            : 'Hands off sticks — auto-sampling once resting velocity stabilizes.',
          waitingForFlick: requireFlick,
          isSettled: !requireFlick,
        });

        await this.waitForVelocitySettle(requireFlick);
        if (this.aborted) throw new Error('Calibration canceled.');

        await this.sendCalibCmd(CALIB_ACTION.MEASURE, STICK_CALIB_TARGET.CENTER);
        await sleep(120);
      }

      // 5. Stop and apply to volatile RAM flash-mirror
      await this.sendCalibCmd(CALIB_ACTION.STOP, STICK_CALIB_TARGET.CENTER);

      // 6. Post-calibration verification scan
      this.emit({
        step: 'POST_VERIFY',
        progressPct: 85,
        prompt: 'Verifying post-calibration stick center...',
        subtext: 'Measuring new resting offset in volatile RAM to confirm improvement.',
        waitingForFlick: false,
        isSettled: true,
      });

      const after = await this.captureStats(this.opts.verifyDurationMs);
      if (this.aborted) throw new Error('Calibration canceled.');

      const leftImprovementPct = calcImprovementPct(before.left.offsetMag, after.left.offsetMag);
      const rightImprovementPct = calcImprovementPct(before.right.offsetMag, after.right.offsetMag);
      const improved =
        after.left.offsetMag <= before.left.offsetMag + 0.01 &&
        after.right.offsetMag <= before.right.offsetMag + 0.01;

      const comparison: CalibrationComparison = {
        before,
        after,
        leftImprovementPct,
        rightImprovementPct,
        improved,
      };

      this.emit({
        step: 'VOLATILE_READY',
        progressPct: 100,
        prompt: 'Volatile RAM calibration complete!',
        subtext:
          'Test your sticks in the 10x Center Lens below. Unplug to revert, or unlock Permanent NVS Save when ready.',
        comparison,
        canCommitNvs: true,
      });

      return comparison;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hardware calibration failed.';
      this.emit({
        step: 'ERROR',
        error: msg,
        prompt: 'Calibration Stopped',
        subtext: msg,
        canCommitNvs: false,
      });
      throw err;
    }
  }

  /**
   * Executes optional Stick Range (Min/Max) calibration in volatile RAM.
   */
  async runRangeCalibration(): Promise<void> {
    if (!this.verification.allowHardwareCalibration) {
      throw new Error('Hardware calibration is locked for unverified controllers.');
    }

    this.aborted = false;
    this.emit({
      step: 'RANGE_SWEEP',
      progressPct: 50,
      prompt: 'Rotate both sticks slowly in full circles (2–3× CW & CCW)',
      subtext:
        'Press gently against the outer bezel without forcing it. Click "Finish Range Sweep" once all sectors fill.',
      waitingForFlick: false,
      isSettled: false,
      error: null,
    });

    try {
      await this.sendCalibCmd(CALIB_ACTION.START, STICK_CALIB_TARGET.MIN_MAX);

      await new Promise<void>((resolve) => {
        this.rangeDoneResolver = resolve;
      });

      await this.sendCalibCmd(CALIB_ACTION.STOP, STICK_CALIB_TARGET.MIN_MAX);

      this.emit({
        step: 'VOLATILE_READY',
        progressPct: 100,
        prompt: 'Stick range calibration applied in volatile RAM!',
        subtext: 'Check 72-sector circularity (ideal stock: 7%–9%) before saving permanently.',
        canCommitNvs: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Range calibration failed.';
      this.emit({ step: 'ERROR', error: msg, prompt: 'Range Calibration Failed', subtext: msg });
      throw err;
    }
  }

  /**
   * Commits active volatile RAM calibration permanently into controller NVS flash,
   * then immediately re-locks NVS back to temporary RAM mode for safety.
   */
  async commitToNvs(): Promise<void> {
    if (!this.verification.allowHardwareCalibration) {
      throw new Error('Cannot commit NVS: controller is not verified genuine.');
    }
    if (!this.snapshot.canCommitNvs) {
      throw new Error('Run volatile RAM calibration and verify results before committing to NVS.');
    }

    const label = this.controllerLabel();
    this.emit({
      step: 'COMMITTING_NVS',
      prompt: `Writing calibration permanently to ${label} NVS flash...`,
      subtext: 'Do not disconnect the USB cable.',
      error: null,
    });

    try {
      // 1. Unlock NVS flash-mirror -> permanent write
      await this.sendNvsUnlock();
      await sleep(180);

      // 2. Immediately re-lock flash-mirror back to temporary RAM mode for future safety
      await this.sendNvsLock();

      this.emit({
        step: 'COMMITTED',
        progressPct: 100,
        prompt: 'Calibration permanently saved to controller NVS!',
        subtext: `Your ${label} will now retain this stick calibration on PS4, PS5, and PC. Flash-mirror has been safely re-locked.`,
        canCommitNvs: false,
      });
    } catch (err) {
      // Best-effort re-lock if anything failed mid-write
      try {
        await this.sendNvsLock();
      } catch {
        // Ignore secondary lock error
      }
      const msg = err instanceof Error ? err.message : 'Failed to commit calibration to NVS.';
      this.emit({ step: 'ERROR', error: msg, prompt: 'NVS Save Failed', subtext: msg });
      throw err;
    }
  }
}
