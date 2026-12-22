# DualShock AI Calibrator — Master Architecture & Build Plan

> **Project Workspace:** `D:\SN850X\Home\Documents\Projects\Dualshock-Calibrator`  
> **Target Hardware (v1):** Official Sony PlayStation 4 DualShock 4 (`CUH-ZCT1x` v1 & `CUH-ZCT2x` v2 over USB)  
> **Future Hardware (v2):** Sony DualSense (`CUH-ZCT3` / `CFI-ZCT1W`) & DualSense Edge  
> **Core Goal:** A sleek, one-click calibration GUI—inspired by `dualshock-tools.github.io`—that inspects current stick calibration, detects and classifies stick drift in real time, performs safe hardware recalibration, and uses AI/ML to compute and apply optimal deadzones and drift compensation.

---

## 1. Executive Summary & Feasibility Check

### Does This Concept Make Sense?
**Yes—with one crucial hardware distinction that shapes the entire architecture:**

1. **What the PS4 DualShock 4 Hardware Can Store Permanently (NVS Flash):**
   Sony's DualShock 4 firmware exposes undocumented USB HID Feature Reports (`0x90`–`0x93`, `0x10`, `0xA0`) that recalibrate **Stick Center Offset** (where `(0, 0)` sits) and **Stick Range / Min-Max** (the outer circularity boundary) directly in the controller's onboard RAM and Non-Volatile Storage (NVS). Once committed to NVS, this fix lives **inside the controller itself** and works natively on PS4, PS5, and PC with zero background software.
2. **What the DS4 Hardware Cannot Store:**
   The DualShock 4's onboard firmware **does not store a configurable deadzone parameter** in NVS flash. Deadzones are enforced in software—either by the game engine, Steam Input, DS4Windows, or a virtual controller driver.
3. **Why Combining Hardware Calibration + AI Deadzone Optimization Is So Effective:**
   - **Static Center Drift** (resting at a steady offset like `(+0.05, -0.03)`) is cured **at the hardware level** by our one-click firmware center calibration.
   - **Dynamic / Mechanical Drift** (potentiometer wiper noise/jitter, spring-return hysteresis where releasing from Left rests at `-0.04` while releasing from Right rests at `+0.03`, or worn carbon tracks) cannot be solved by re-centering alone. Our **AI Drift Engine** analyzes high-frequency stick telemetry, classifies the exact mechanical failure mode, calculates the **minimum viable asymmetric/elliptical deadzone + smooth rescaling curve**, and either **exports ready-to-use profiles** (DS4Windows, Steam Input, in-game settings) or **applies them live** via a lightweight Windows virtual controller companion.

### Two-Layer Hybrid Architecture

| Layer | Responsibility | Persistence / Scope | Zero-Anti-Cheat Risk? |
| :--- | :--- | :--- | :--- |
| **Layer 1: Hardware Calibration Engine** | Genuine controller verification, volatile RAM center/range calibration, circularity check, and safety-gated NVS flash commit. | Permanent on controller hardware (works on PS4, PS5, PC). | **Yes (100% hardware-native)** |
| **Layer 2: AI Drift Diagnostics & Deadzone Engine** | 250 Hz telemetry capture, ML drift classification, optimal elliptical/radial deadzone & anti-deadzone curve calculation, profile export, and optional real-time adaptive filter. | Exported profiles (DS4Windows / Steam Input) or live Windows virtual controller passthrough (`ViGEmBus`). | Profiles: **Yes**; Virtual driver: **Varies by game anti-cheat** (documented in Section 9) |

---

## 2. Product Vision & One-Click User Experience

The UX is designed around a **single hero action** ("One-Click Smart Calibrate") while keeping advanced diagnostics and manual fine-tuning accessible for power users.

### 2.1 The One-Click Smart Calibration State Machine

```text
[1. IDLE / CONNECT]
   │ User plugs in DS4 via USB data cable & clicks "Connect Controller"
   ▼
[2. HARDWARE HANDSHAKE & SAFETY CHECK]
   │ Verify VID=0x054C, PID=0x05C4 or 0x09CC
   │ Query Firmware Info (0xA3) & Calibration Flags (0x10)
   │ Clone/Counterfeit Check (block NVS writes if clone detected)
   ▼
[3. ONE-CLICK DIAGNOSTIC SCAN (5 seconds hands-off)]
   │ User clicks "Auto-Diagnose & Calibrate"
   │ Phase A (3s): Hands-off resting telemetry capture @ 250 Hz (750 samples)
   │   → Measures baseline static offset, RMS jitter, spike rate
   │ Phase B (Guided 8s): Quick 4-direction flick & release (TL → TR → BL → BR)
   │   → Measures spring-return hysteresis & feeds DS4 hardware center sampler
   ▼
[4. AUTOMATED VOLATILE RAM CALIBRATION]
   │ Executes SET 0x90 Center Calibration in volatile RAM (100% reversible)
   │ Optional prompt for 5-second slow circular sweep (Range / Circularity)
   ▼
[5. POST-CALIBRATION VERIFICATION & AI ANALYSIS]
   │ Re-samples 3s resting telemetry + flick test
   │ AI Engine classifies residual drift & computes Before vs. After scorecard
   │ AI Optimizer calculates optimal elliptical/radial deadzone & response curve
   ▼
[6. ACTION HUB (User Chooses Output)]
   ├── [A] Save Hardware Center Permanently to Controller (NVS Commit — double-confirmed)
   ├── [B] Export Optimal Deadzone Profile (DS4Windows .xml / Steam Input / In-Game Guide)
   ├── [C] Activate Live AI Deadzone Filter (Optional Windows Companion Daemon)
   └── [D] Revert to Factory / Previous Calibration (Unplug or Reboot Controller)
```

### 2.2 GUI Layout & Core Visual Modules
1. **Top Device Status Bar:** Connection state, Controller Model (`DS4 v1` / `DS4 v2`), USB VID:PID, Firmware Version, Battery %, Genuine/Clone verification badge, and NVS Lock state (`Volatile RAM` vs. `Committed`).
2. **Hero One-Click Action Panel:** Single prominent button (`Start One-Click AI Calibration`) with an inline progress stepper showing the current stage and clear, zero-jargon prompts (e.g., *"Hands off sticks — scanning resting drift..."*).
3. **Dual High-Precision Stick Scopes (Left & Right):**
   - **Full-Range Canvas:** Real-time position dot, 72-sector circularity ring (highlighting overshoot/undershoot; target stock circularity `7%–9%`), and live deadzone geometry overlay (visualizing the AI-computed elliptical/radial deadzone).
   - **10x Magnified Center Lens (`±0.20` zoom):** Makes micro-drift (`0.01–0.08`), jitter clouds, and directional hysteresis immediately visible to the naked eye.
4. **AI Drift Health Scorecard:**
   - Per-stick health grade (`A+` to `F`), detected drift archetype (*Static Offset*, *Spring Hysteresis*, *Potentiometer Noise*, *Wiper Dropout*), exact metrics (Before vs. After resting magnitude, jitter RMS, hysteresis radius, circularity error %).
   - Plain-English recommendation card (e.g., *"Hardware re-centering eliminated 88% of your left-stick drift. Apply a 4.2% radial deadzone in Steam/DS4Windows to cover minor spring play."*).
5. **Deadzone Lab & Curve Previewer:**
   - Preset selector: **Competitive** (+15% safety margin), **Balanced** (+25% margin), **Safe** (+40% margin).
   - Toggle between **Radial**, **Elliptical (Asymmetric X/Y)**, and **Axial/Cross** deadzones.
   - Live input-vs-output response curve graph showing raw ADC input vs. AI-filtered output.
6. **NVS Commit Safety Gate:**
   - Locked until volatile RAM calibration completes and shows measurable improvement.
   - Requires explicit risk acknowledgment checkbox + battery check before unlocking NVS flash write.

---

## 3. Hardware & Protocol Specification (DualShock 4)

### 3.1 Supported USB Identifiers
| Controller | Vendor ID (VID) | Product ID (PID) | Transport Required |
| :--- | :--- | :--- | :--- |
| Sony DualShock 4 v1 (`CUH-ZCT1x`) | `0x054C` | `0x05C4` | Wired USB Data Cable |
| Sony DualShock 4 v2 (`CUH-ZCT2x`) | `0x054C` | `0x09CC` | Wired USB Data Cable |
| Sony DualSense (Phase 6 Roadmap) | `0x054C` | `0x0CE6` | Wired USB Data Cable |

> **Transport Rule:** Bluetooth HID does not expose Sony's calibration feature reports reliably and introduces variable polling jitter. The UI must detect Bluetooth connections and instruct the user to connect via a USB data cable (disconnecting Bluetooth first).

### 3.2 USB Input Report (`0x01`) Analog Stick Parsing
Over USB, the DualShock 4 streams 64-byte HID Input Reports (`Report ID 0x01`) at ~250 Hz (4 ms interval):
- **Byte 1:** Left Stick X (`LX`), unsigned 8-bit `0–255` (nominal center `128`)
- **Byte 2:** Left Stick Y (`LY`), unsigned 8-bit `0–255` (nominal center `128`, `0` = Up, `255` = Down)
- **Byte 3:** Right Stick X (`RX`), unsigned 8-bit `0–255` (nominal center `128`)
- **Byte 4:** Right Stick Y (`RY`), unsigned 8-bit `0–255` (nominal center `128`)
- **Normalization Formula:**
  $$\text{norm}(v) = \frac{v - 127.5}{127.5} \in [-1.0, +1.0]$$
  *(We also retain raw 8-bit integer counts `0–255` alongside normalized floats for exact ADC quantization analysis—1 LSB $\approx 0.00784$).*

### 3.3 Sony DS4 HID Feature Reports (Calibration & NVS)
Adapted from the MIT-licensed `dualshock-tools` protocol specification:

| Report ID | Direction | Name | Purpose & Payload Structure |
| :--- | :--- | :--- | :--- |
| `0x10` | `GET` | `GET_CALIB_FLAG` | Reads 4 bytes (two `uint16_t`). Byte 2 bitmask: `0x01` = `isStickMinMaxCalibOk`, `0x02` = `isStickCenterCalibOk`, `0x04` = `isL2CalibOk`, `0x08` = `isR2CalibOk`. |
| `0x90` | `SET` | `SET_CALIBRATION_COMMAND` | `[Action, Device, Target, Data1, Data2]`<br>• `Action`: `1` = Start, `2` = Stop, `3` = Measure<br>• `Device`: `1` = AnalogStick, `2` = MotionSensor, `3` = TriggerKey<br>• `Target` (for AnalogStick): `1` = `StickCenter`, `2` = `StickMinMax` |
| `0x91` | `GET` | `GET_CALIBRATION_STATE` | Returns `[deviceId, targetId, stateId]` to poll active calibration state. |
| `0x92` | `GET` | `GET_CALIBRATION_RESULT` | Returns `[deviceId, targetId, stateId]` with calibration completion/error status. |
| `0x93` | `GET` | `GET_CALIBRATION_DATA` | Returns chunked raw sampled calibration data `[deviceId, targetId, numPackets, curPacket, dataLen, ...data]`. |
| `0xA0` | `SET` | `SET_TEST_COMMAND` | Controls NVS flash-mirror mode (temporary volatile RAM vs. permanent NVS flash commit) and controller soft-reboot. |
| `0xA3` | `GET` | `GET_FIRM_INFO` | Retrieves controller build date, firmware version, and hardware revision (used for genuine Sony verification & clone detection). |

### 3.4 Exact Calibration Command Sequences
1. **Stick Center Calibration (Volatile RAM):**
   - `SET 0x90 [0x01, 0x01, 0x01]` → Start center calibration
   - Repeat 4× (after user releases sticks from Top-Left, Top-Right, Bottom-Left, Bottom-Right):
     - Wait until stick velocity $\approx 0$ (auto-detected by our velocity gate!)
     - `SET 0x90 [0x03, 0x01, 0x01]` → Sample center point
   - `SET 0x90 [0x02, 0x01, 0x01]` → Stop and apply to RAM flash-mirror
2. **Stick Range / Min-Max Calibration (Volatile RAM):**
   - `SET 0x90 [0x01, 0x01, 0x02]` → Start min-max calibration
   - User slowly rotates both sticks 2–3 full circles CW & CCW along the bezel while the UI tracks 72-sector coverage until all 72 sectors reach saturation.
   - `SET 0x90 [0x02, 0x01, 0x02]` → Stop and apply to RAM flash-mirror.
3. **Permanent NVS Commit (Safety-Gated):**
   - Unlock NVS write mode via `SET 0xA0` flash-mirror status command (`0` = permanent), commit active RAM calibration, then immediately re-lock flash-mirror back to temporary (`1`) to prevent accidental future writes.

### 3.5 Safety & Brick-Prevention Guarantees
- **Volatile-First Default:** Every calibration writes to RAM only. Unplugging or rebooting the controller cleanly restores the previous flash state.
- **Clone Controller Lockout:** If `GET 0xA3` or `GET 0x10` fails, returns malformed lengths, or mismatches known Sony DS4 firmware signatures, the app enters **Read-Only Diagnostic & AI Deadzone Mode** (all `0x90` / `0xA0` write commands are hard-disabled).
- **Atomic Step Guard:** Calibration state machine disables disconnect/close warnings while `SET 0x90` is active so a controller is never left mid-sequence.
- **Pre-Commit Verification Gate:** "Save Permanently to Controller" remains disabled until post-calibration telemetry confirms resting drift improved and sticks still reach full range (`≥ 0.95` in all 4 cardinal directions).

---

## 4. AI & Machine Learning Drift Engine

Rather than using "AI" as a marketing label, the intelligence layer is engineered as a **deterministic + machine-learned signal-processing pipeline** that runs locally with zero cloud latency and zero privacy leakage.

### 4.1 High-Frequency Telemetry Capture
During the one-click diagnostic pass, the app captures two structured buffers per stick (`Left`, `Right`) at native USB polling rate (~250 Hz):
- **Buffer A — Resting Baseline (`3.0s`, ~750 frames):** Hands completely off sticks.
- **Buffer B — 4-Quadrant Flick & Return (`4 × 2.0s`):** User pushes stick to each diagonal corner and releases; the engine records the release transient and the 1.0s settled resting cluster after each release.
- **Buffer C — Optional Circular Sweep (`5.0s`):** Full 360° bezel sweep binned into 72 angular sectors ($5^\circ$ each).

### 4.2 Feature Engineering Suite (Per Stick)
From Buffers A, B, and C, we extract a 14-dimensional feature vector $\mathbf{f} \in \mathbb{R}^{14}$:

| Feature | Formula / Definition | What It Reveals |
| :--- | :--- | :--- |
| `mean_x`, `mean_y` | Arithmetic mean of resting samples | Static center offset direction & magnitude |
| `offset_mag` | $\sqrt{\text{mean}_x^2 + \text{mean}_y^2}$ | Total Euclidean center offset |
| `std_x`, `std_y` | Standard deviation of resting samples | Potentiometer electrical noise / jitter |
| `p99_radius` | 99.5th percentile distance from `(0, 0)` | True resting drift envelope (outlier-resistant) |
| `p99_centered_radius` | 99.5th percentile distance from `(mean_x, mean_y)` | Residual wobble *after* perfect re-centering |
| `hysteresis_x`, `hysteresis_y` | Max spread between settled centers after Left vs. Right (or Up vs. Down) flicks | Mechanical spring play / loose gimbal |
| `spike_rate` | Count of frame-to-frame jumps $> 0.05$ during hands-off rest per second | Dirty carbon track / intermittent wiper dropout |
| `max_spike` | Largest single-frame jump during rest | Severity of wiper glitching |
| `drift_slope` | Linear regression slope of position over the 3s rest window | Slow creep / thermal or capacitive drift |
| `circularity_err` | Mean radial deviation from unit circle across 72 sectors | Range calibration health (ideal stock: `7%–9%`) |
| `max_reach_min` | Minimum cardinal reach among N, S, E, W | Detects worn pots failing to hit `1.0` |

### 4.3 ML Drift Archetype Classifier
We train a lightweight **Gradient Boosted Decision Tree (LightGBM / XGBoost) or compact 2-layer MLP** on a curated dataset of real + physically modeled synthetic DS4 telemetry traces (exported to **ONNX Runtime Web / pure TypeScript decision-tree JSON** so inference takes `< 0.5 ms` directly in the browser with zero backend required).

**Output Classes (with confidence scores):**
1. **`HEALTHY`**: `offset_mag < 0.025`, `p99_centered_radius < 0.015`, `spike_rate == 0`.
2. **`STATIC_OFFSET`**: High `offset_mag`, low `p99_centered_radius` and low `hysteresis`. → **Fix:** One-click NVS center calibration completely resolves it; minimal deadzone (`3%–4%`) needed.
3. **`SPRING_HYSTERESIS`**: Center shifts depending on which direction the stick was released from (`hysteresis > 0.03`), low `spike_rate`. → **Fix:** NVS center calibration + AI-fitted elliptical deadzone covering the 4-quadrant return hull.
4. **`POTENTIOMETER_JITTER`**: High `std_x`/`std_y` and `spike_rate > 0.5/s` while untouched. → **Fix:** Wider adaptive deadzone + real-time Kalman/EMA micro-jitter filter (in companion mode) + recommendation to clean potentiometer with isopropyl alcohol / contact cleaner.
5. **`SEVERE_HARDWARE_FAULT`**: `max_spike > 0.25`, `p99_centered_radius > 0.20`, or `max_reach_min < 0.80`. → **Fix:** Warn user that software deadzones would cripple playability; recommend physical potentiometer replacement or upgrading to **Hall-Effect / TMR thumbstick modules** (which our tool can then calibrate!).

### 4.4 Automated Deadzone & Response Curve Optimizer
Given the post-calibration resting + hysteresis point cloud $\{(x_i, y_i)\}_{i=1}^N$:

1. **Axis-Aligned Elliptical Envelope (Optimal for Asymmetric Drift):**
   $$d_x = \max\left(d_{\min},\; Q_{0.995}(|x_i|) \cdot (1 + m)\right), \qquad d_y = \max\left(d_{\min},\; Q_{0.995}(|y_i|) \cdot (1 + m)\right)$$
   where $d_{\min} = 0.025$ (hardware ADC floor ~3 LSBs) and $m$ is the user's safety margin preset:
   - **Competitive:** $m = 0.15$ (+15% buffer, tightest aim)
   - **Balanced (Default):** $m = 0.25$ (+25% buffer)
   - **Safe:** $m = 0.40$ (+40% buffer, zero phantom input)
2. **Radial Deadzone Equivalent (For Games / Steam Input / DS4Windows):**
   $$d_{\text{radial}} = \max\left(d_{\min},\; Q_{0.995}\left(\sqrt{x_i^2 + y_i^2}\right) \cdot (1 + m)\right)$$
3. **Scaled Radial Rescaling (Anti-Deadzone Preservation):**
   Instead of a harsh step-function deadzone that makes small aim adjustments feel "sticky," our live filter and curve preview apply smooth radial rescaling:
   $$r_{\text{out}} = \begin{cases} 0 & \text{if } r \le d \\ \left(\frac{r - d}{1 - d}\right)^\gamma & \text{if } r > d \end{cases}$$
   where $\gamma = 1.0$ is linear (default) and tunable (`0.8–1.5`) for precision FPS aiming.
4. **Live Adaptive Micro-Drift Filter (Optional Phase 6 Companion Mode):**
   - Uses a **Zero-Velocity Update (ZUPT) Bias Tracker**: when the stick stays within a tight variance band (`std < 0.008`) for $> 400\text{ ms}$ near center (`r < 0.15`), a slow Exponential Moving Average ($\alpha = 0.002$) tracks and subtracts slow thermal/potentiometer creep without ever fighting intentional slow aiming!
   - Pairs with a **1-Euro Filter** (adaptive low-pass filter) that aggressively smooths high-frequency wiper jitter at low stick speeds while dropping latency to near-zero during fast flicks.

---

## 5. System Architecture & Technology Stack

### 5.1 Recommended Hybrid Stack
To give you both the **instant, zero-install feel of `dualshock-tools.github.io`** AND **real system-wide AI deadzone enforcement on Windows**, we split the repo into two clean, decoupled packages inside a monorepo:

| Component | Tech Stack | Why This Stack? |
| :--- | :--- | :--- |
| **Core Web App (`apps/web`)** | **React 19 + TypeScript + Vite + Tailwind CSS + HTML5 Canvas** | Instant browser launch (`localhost` or GitHub Pages), native **WebHID API** support in Chrome/Edge, 60/120fps Canvas stick scopes, zero installation needed for hardware calibration + AI diagnostics + profile export. |
| **Shared Calibration & AI Engine (`packages/core`)** | **Pure TypeScript** (strict mode, zero DOM deps) | Contains DS4 HID report encoders/decoders, state machines, feature extraction, ML classifier inference, and deadzone math. Shared cleanly between the Web App, CLI tests, and Desktop Companion. |
| **ML Training & Synthetic Data Lab (`ml/`)** | **Python 3.11 + NumPy + scikit-learn / LightGBM** | Generates realistic synthetic drift datasets, trains/evaluates the drift classifier, and exports compact JSON decision-tree weights consumed directly by `packages/core` (zero runtime Python dependency in the web app!). |
| **Windows Live Companion (`apps/companion`, Phase 6)** | **Rust (or Python + `vgamepad` / `hidapi`) + ViGEmBus + HidHide** | Optional lightweight system-tray app that reads the DS4 via HIDAPI, applies the AI elliptical deadzone + 1-Euro/ZUPT filter at <1ms latency, and outputs a clean virtual DS4/X360 controller to Windows games. |

### 5.2 Repository Structure
```text
D:\SN850X\Home\Documents\Projects\Dualshock-Calibrator\
├── BUILD_PLAN.md                      # This master architecture & build plan
├── package.json                       # Monorepo workspace root (npm/pnpm workspaces)
├── packages/
│   └── core/                          # Shared hardware protocol + AI math (100% unit-tested)
│       ├── src/
│       │   ├── hid/
│       │   │   ├── ds4Protocol.ts     # Report IDs, byte offsets, VID/PIDs, command builders
│       │   │   ├── ds4Device.ts       # Abstract HID transport interface (WebHID + Mock)
│       │   │   ├── calibrationFsm.ts  # Volatile RAM & NVS safety-gated state machine
│       │   │   └── cloneDetector.ts   # Genuine Sony signature & firmware validation
│       │   ├── telemetry/
│       │   │   ├── ringBuffer.ts      # 250 Hz timestamped stick sample buffer
│       │   │   ├── featureExtractor.ts# 14-feature drift & hysteresis extractor
│       │   │   └── circularity.ts     # 72-sector radial error calculator
│       │   ├── ai/
│       │   │   ├── driftClassifier.ts # On-device ML tree inference + confidence scores
│       │   │   ├── deadzoneOptimizer.ts # Elliptical/radial deadzone + curve solver
│       │   │   ├── modelWeights.json  # Exported trained classifier weights
│       │   │   └── diagnosticReport.ts# Plain-English diagnosis & recommendations
│       │   └── exporters/
│       │       ├── ds4WindowsXml.ts   # Generates DS4Windows profile XML
│       │       ├── steamInputGuide.ts # Generates exact Steam Input deadzone config
│       │       └── jsonSnapshot.ts    # Full session diagnostic export
│       └── tests/
│           ├── mockDs4Device.ts       # Virtual DS4 HID simulator for safe testing
│           ├── calibrationFsm.test.ts
│           └── deadzoneOptimizer.test.ts
├── apps/
│   ├── web/                           # Primary WebHID Calibration & AI GUI
│   │   ├── src/
│   │   │   ├── components/
│   │   │   │   ├── DeviceHeader.tsx
│   │   │   │   ├── OneClickWizard.tsx # Hero 1-click automated calibration flow
│   │   │   │   ├── StickScopeCanvas.tsx # Dual full-range + 10x zoom center lens
│   │   │   │   ├── DriftScorecard.tsx # AI health grade, archetype & before/after
│   │   │   │   ├── DeadzoneLab.tsx    # Interactive deadzone geometry & curve editor
│   │   │   │   ├── NvsCommitModal.tsx # Double-confirmed permanent flash safety gate
│   │   │   │   └── ExportPanel.tsx    # DS4Windows / Steam / JSON exporters
│   │   │   ├── hooks/
│   │   │   │   └── useDualShock.ts    # WebHID lifecycle & 250 Hz input loop
│   │   │   └── App.tsx
│   │   └── vite.config.ts
│   └── companion/                     # Phase 6: Windows Live Virtual Controller Filter
│       ├── README.md
│       └── src/                       # ViGEmBus + HidHide + 1-Euro/ZUPT real-time filter
└── ml/                                # Offline ML training & synthetic drift benchmark
    ├── generate_synthetic_data.py     # Simulates 10,000+ labeled stick drift traces
    ├── train_classifier.py            # Trains LightGBM/RF & exports modelWeights.json
    └── evaluate.py                    # Confusion matrix & deadzone coverage benchmarks
```

### 5.3 Core Data Schemas

**`TelemetryFrame`**
```ts
export interface TelemetryFrame {
  timestampMs: number;
  raw: { lx: number; ly: number; rx: number; ry: number }; // 0..255
  norm: { lx: number; ly: number; rx: number; ry: number }; // -1.0..+1.0
}
```

**`StickDiagnosticResult`**
```ts
export type DriftArchetype =
  | 'HEALTHY'
  | 'STATIC_OFFSET'
  | 'SPRING_HYSTERESIS'
  | 'POTENTIOMETER_JITTER'
  | 'SEVERE_HARDWARE_FAULT';

export interface StickDiagnosticResult {
  stick: 'left' | 'right';
  archetype: DriftArchetype;
  confidence: number; // 0.0 - 1.0
  healthGrade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  metrics: {
    meanOffsetX: number;
    meanOffsetY: number;
    offsetMagnitude: number;
    jitterRms: number;
    hysteresisRadius: number;
    spikeRatePerSec: number;
    circularityErrorPct: number | null;
  };
  recommendedDeadzone: {
    radial: number;          // e.g. 0.045 (4.5%)
    ellipticalX: number;     // e.g. 0.048
    ellipticalY: number;     // e.g. 0.032
    recommendedCurveGamma: number;
    marginPreset: 'competitive' | 'balanced' | 'safe';
  };
  summary: string;
  actionItems: string[];
}
```

---

## 6. Output & Ecosystem Integrations

1. **On-Controller NVS Flash (Native Everywhere):**
   - Permanently saves the newly calibrated stick center & range to the DS4's flash memory so your PS4 console, PS5 (PS4 games), and PC all receive centered sticks automatically.
2. **DS4Windows Profile Exporter (`.xml`):**
   - Generates a valid DS4Windows profile XML pre-populated with `<LSDeadZone>`, `<RSDeadZone>`, `<LSAntiDeadZone>`, `<RSAntiDeadZone>`, and `<LSDeadZoneType>` (`Radial` or `Axial`) computed by the AI optimizer.
3. **Steam Input & In-Game Settings Card:**
   - Outputs exact percentage values and Steam Controller Configurator deadzone coordinates (`0–32767` scale + `%` scale) with one-click copy buttons.
4. **Live AI Virtual Controller Filter (Phase 6 Windows Companion):**
   - Imports the exported `deadzone_profile.json` from the web app.
   - Hides the raw drifting DS4 from games via **HidHide** and exposes a filtered virtual DS4/Xbox controller via **ViGEmBus** with real-time elliptical deadzone + 1-Euro jitter smoothing + ZUPT slow-drift tracking.

---

## 7. Phased Build Plan & Execution Milestones

### Phase 0: Workspace Scaffolding & Dev Infrastructure
- [ ] Initialize monorepo (`package.json` workspaces, TypeScript strict config, Vitest, ESLint/Prettier).
- [ ] Set up `apps/web` (Vite + React + TypeScript + Tailwind CSS) and `packages/core`.
- [ ] Build `MockDs4Device` simulator capable of injecting synthetic static offset, spring hysteresis, and potentiometer noise so the entire app can be developed and tested **without touching real hardware**.
- **Exit Gate:** `npm run test` and `npm run dev` pass with mock controller streaming 250 Hz synthetic telemetry.

### Phase 1: WebHID Driver & High-Precision Stick Visualizer
- [ ] Implement `ds4Protocol.ts` (VID/PID filters `054C:05C4`, `054C:09CC`, Input Report `0x01` parser, Feature Reports `0x10`, `0xA3`).
- [ ] Implement `cloneDetector.ts` (validates genuine Sony DS4 firmware signatures).
- [ ] Build `StickScopeCanvas.tsx` with dual full-range + **10x magnified center lens** (`±0.20`) and live **72-sector circularity ring**.
- [ ] Build `DeviceHeader.tsx` showing live connection status, model, firmware, battery, and polling rate (Hz).
- **Exit Gate:** Real DS4 connects over USB in Chrome/Edge, displays live raw/normalized stick coordinates at ~250 Hz, and accurately identifies genuine vs. unsupported hardware.

### Phase 2: One-Click Hardware Calibration Engine (Volatile RAM + NVS Safety Gate)
- [ ] Implement `calibrationFsm.ts` supporting:
  - `SET 0x90` Stick Center Calibration (`Start` → 4× auto-velocity-gated `Measure` → `Stop`)
  - `SET 0x90` Stick Range / Min-Max Calibration (`Start` → 72-sector coverage monitor → `Stop`)
  - `GET 0x91` / `GET 0x92` state & result polling
  - `SET 0xA0` NVS unlock/commit/re-lock sequence and soft-reboot revert
- [ ] Build `OneClickWizard.tsx` that automates the entire baseline scan → guided 4-corner flick → volatile RAM center calibration → post-calibration verification in one cohesive flow.
- [ ] Build `NvsCommitModal.tsx` with mandatory volatile verification check, battery check, and risk confirmation before permanent flash write.
- **Exit Gate:** Verified on mock device (unit tests covering every state transition & error abort) and tested in volatile RAM mode on a real DS4 (verifying unplug reverts cleanly).

### Phase 3: Telemetry Feature Extraction & ML Drift Classifier
- [ ] Build `ml/generate_synthetic_data.py` to synthesize 10,000+ labeled stick telemetry sessions across all 5 drift archetypes (`HEALTHY`, `STATIC_OFFSET`, `SPRING_HYSTERESIS`, `POTENTIOMETER_JITTER`, `SEVERE_HARDWARE_FAULT`).
- [ ] Build `ml/train_classifier.py` (scikit-learn / LightGBM) achieving `≥ 95%` macro-F1 on held-out test set, and export compact `modelWeights.json` into `packages/core/src/ai/`.
- [ ] Implement `featureExtractor.ts` and `driftClassifier.ts` in pure TypeScript with parity unit tests against Python outputs.
- **Exit Gate:** TypeScript inference matches Python reference predictions to `< 1e-6` tolerance and runs in `< 1 ms`.

### Phase 4: AI Deadzone Optimizer & Interactive Deadzone Lab
- [ ] Implement `deadzoneOptimizer.ts` (99.5th-percentile elliptical & radial hulls, Competitive/Balanced/Safe margins, scaled radial rescaling curve).
- [ ] Build `DriftScorecard.tsx` (Before vs. After comparison cards, health grade, archetype badge, plain-English diagnosis & hardware maintenance advice).
- [ ] Build `DeadzoneLab.tsx` allowing the user to preview the AI-computed deadzone live on their actual stick movement (seeing raw drifting dot vs. stabilized AI-filtered dot side by side!).
- **Exit Gate:** Live preview visibly eliminates phantom drift on a drifting controller while keeping outer-range responsiveness smooth.

### Phase 5: Profile Exporters & UI Polish
- [ ] Implement `ds4WindowsXml.ts`, `steamInputGuide.ts`, and `jsonSnapshot.ts` exporters.
- [ ] Add session history (localStorage) to track stick drift degradation over months (early warning when potentiometers are wearing out).
- [ ] Polish dark-mode hardware-lab aesthetic, keyboard accessibility, and responsive layout.
- **Exit Gate:** Exported `.xml` loads cleanly in DS4Windows; full end-to-end one-click flow completes in under 20 seconds.

### Phase 6: Windows Live AI-Deadzone Companion & DualSense Expansion (Optional v2)
- [ ] Build lightweight Windows companion (`apps/companion`) using HIDAPI + **ViGEmBus** + **HidHide** to enforce the AI elliptical deadzone + 1-Euro/ZUPT micro-drift filter system-wide at `< 1 ms` latency.
- [ ] Add Sony DualSense (`054C:0CE6`, Feature Reports `0x82`/`0x83`) and DualSense Edge read-only/modded NVS support.

---

## 8. Testing, Verification & Hardware Safety Protocol

1. **Zero-Risk Mock Simulation Suite (Automated CI):**
   - Every HID command sequence (`0x90`, `0x91`, `0x92`, `0xA0`) is tested against `MockDs4Device` verifying exact byte arrays, timeout recovery, and clone lockout behavior.
   - Drift classifier and deadzone optimizer are benchmarked against 2,000 synthetic test cases confirming `0%` false-negative deadzone leakage on `Balanced` preset.
2. **Real-Hardware Bring-Up Protocol:**
   - **Step 1 (Read-Only):** Connect real DS4 via USB, verify `GET 0xA3` firmware readout and `0x01` input stream without sending a single `SET` command.
   - **Step 2 (Volatile RAM Only):** Run One-Click Calibration in RAM mode; inspect Before/After 10x Center Lens; unplug and re-plug controller to confirm factory calibration restores cleanly.
   - **Step 3 (Permanent NVS Commit):** Only after Step 2 confirms clean centering and full cardinal reach (`≥ 0.95`), unlock and commit to NVS.

---

## 9. Risks, Limitations & Hardware Reality Check

- **What Software & AI Cannot Fix:** If a potentiometer's internal carbon track is physically scraped bare (causing sudden `100%` snap-to-edge spikes) or a centering spring is snapped, software deadzones would need to exceed `20%–30%`, making games feel sluggish. Our AI classifier explicitly detects this (`SEVERE_HARDWARE_FAULT`) and recommends physical cleaning or upgrading to **Hall-Effect / TMR thumbsticks** instead of masking a broken stick.
- **Browser & USB Constraints:** WebHID works in desktop **Chrome, Edge, and Opera** over a **USB data cable** (charge-only cables will not enumerate the controller; Firefox and Safari do not support WebHID).
- **Anti-Cheat Awareness (PC Gaming):**
  - **Layer 1 (Hardware NVS Calibration)** is 100% safe with every anti-cheat (Vanguard, Ricochet, EAC, BattlEye) because it modifies only the controller's factory calibration registers and runs zero background software.
  - **Layer 2 (Exported Steam Input / In-Game Deadzones)** is also 100% safe.
  - **Phase 6 (Live ViGEmBus Virtual Controller Companion)** can be flagged or blocked by strict kernel-level anti-cheats in certain competitive titles (e.g., Valorant, Call of Duty); the companion UI will include a clear warning and one-click bypass toggle.
