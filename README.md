# DualShock 4 AI Calibrator

[![Badge](https://github.com/Cappuccino-san/Dualshock-Calibrator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Cappuccino-san/Dualshock-Calibrator/actions/workflows/ci.yml)
[![Badge](https://img.shields.io/github/v/release/Cappuccino-san/Dualshock-Calibrator)](https://github.com/Cappuccino-san/Dualshock-Calibrator/releases)
[![Badge](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Badge](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Badge](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Badge](https://img.shields.io/badge/WebHID-USB_250Hz-06B6D4)](https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API)
[![Badge](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

A local-first **PlayStation 4 (DualShock 4) hardware calibration GUI, on-device AI stick-drift analyzer, and Windows live filter companion**. It combines genuine Sony WebHID volatile-RAM & NVS flash calibration (`SET 0x90` / `SET 0xA0`) with a 14-feature telemetry classifier, optimal elliptical deadzone calculator, DS4Windows/Steam exporters, and a 250 Hz `ViGEmBus` live companion.

**Stack:** TypeScript 5.8 · React 19 · Vite 6 · Tailwind CSS v4 · WebHID (250 Hz) · Python 3.13 (`hidapi` + `vgamepad`) · MIT License

## Architecture & Key Systems

### Layer 1 — Hardware Calibration (WebHID)
- **Genuine Sony Verification**: Validates Sony VID `0x054C` (`DS4 v1 0x05C4` / `DS4 v2 0x09CC`) and firmware build metadata (`GET 0xA3`) before unlocking hardware writes; blocks clone/unverified controllers automatically.
- **2-Click Safe Calibration Flow**: Runs 4-sample center calibration (`SET 0x90`) in **volatile RAM first** (100% reversible by unplugging), measures Before → After resting drift, and gates permanent NVS flash commits (`SET 0xA0` unlock → immediate re-lock) behind a hardware & battery safety modal.
- **Live 60fps Dual Scopes**: 72-sector full-range circularity analyzer paired with a **10x magnified center lens** (`±0.20` zoom) streaming raw 8-bit ADC telemetry at 250 Hz.

### Layer 2 — On-Device AI Drift Engine & Live Companion
- **14-Feature Telemetry Classifier**: Distinguishes `Healthy`, `Static Offset`, `Spring Hysteresis`, `Potentiometer Jitter`, and `Severe Hardware Fault` with `A+`–`F` health grades and actionable repair recommendations.
- **AI Deadzone Optimizer & 1-Euro Filter Lab**: Computes per-axis **elliptical**, radial, or axial deadzones (`Competitive`, `Balanced`, `Safe`) with linear range rescaling and adaptive 1-Euro low-pass jitter smoothing.
- **Exporters & Drift History**: One-click **DS4Windows (`.xml`)**, **Steam Input** deadzone guide, **JSON diagnostic snapshots**, and `localStorage` wear tracking over time.
- **Windows Live Companion (`apps/companion`)**: Python `hidapi` + `ViGEmBus` virtual Xbox 360 / DS4 bridge that loads your latest exported JSON snapshot and applies elliptical deadzones + 1-Euro jitter filtering (plus optional ZUPT thermal-drift tracking) live to PC games.

## Quick Start

### Prerequisites
- **Desktop Chromium browser** (Chrome, Edge, or Opera) for WebHID USB access
- **Node.js 20+** (`npm`)
- **Python 3.11+** (optional, for Windows Live Companion) + [ViGEmBus 1.22.0](https://github.com/nefarius/ViGEmBus/releases)

### 1. Install & Build
```powershell
git clone https://github.com/Cappuccino-san/Dualshock-Calibrator.git
cd Dualshock-Calibrator
npm install
npm run build
```

### 2. Launch (One-Click Windows Control Center)
Double-click **`DualShock-AI-Calibrator.bat`** in the project root:
- **`[1]` Open Calibrator App** — Serves the compiled `v1.0` production build on `http://localhost:4173` and opens Chrome.
- **`[2]` Start Live AI Companion** — Auto-loads your newest `ds4_diagnostic_*.json` from `diagnostics\`, `data\profiles\`, or `Downloads\` and outputs a filtered virtual Xbox 360 controller via ViGEmBus.
- **`[3]` Dry-Run Telemetry Monitor** — Streams live raw vs. AI-filtered coordinates in the terminal without ViGEmBus.
- **`[4]` Stop Background Web Server** — Cleanly stops the local server.

### 3. Optional: Set Up Python Live Companion
```powershell
cd apps\companion
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 4. Calibrate Your Controller in 2 Clicks
1. Plug in your DualShock 4 via USB and launch Option **`[1]`**.
2. Set the controller flat (hands off sticks) and click **`1-Click Full Optimize`** — runs volatile RAM calibration, flushes stale telemetry, runs a clean 250 Hz AI scan, logs Drift History, and downloads `.json` + `.xml` profiles.
3. Review the Before → After scorecard and click **`Confirm & Save Permanently (NVS)`** to persist calibration across PS4, PS5, and PC.

## Project Layout

```text
Dualshock-Calibrator/
├── apps/
│   ├── web/            # React 19 + Vite + Tailwind CSS v4 WebHID GUI
│   └── companion/      # Python 250 Hz hidapi + ViGEmBus live filter companion
├── packages/
│   └── core/           # TypeScript DS4 HID protocol, FSM, AI engine, exporters
├── data/               # Master architecture plan & sample profiles
├── .github/            # CI workflow, Dependabot, PR & Issue templates
├── DualShock-AI-Calibrator.bat
└── package.json
```

## Verification & Testing

Every push and pull request runs automated CI gates across both the TypeScript core/web app and the Python companion:

```powershell
# TypeScript typecheck, 22 Vitest core unit tests (DS4 + DualSense), and production bundle
npm run typecheck
npm run test
npm run build

# Python companion unit tests (7 tests covering filters, ZUPT, DS4/DualSense HID, game profiles)
python -m unittest discover -s apps/companion/tests -t apps/companion -v
```

## Latest Release Highlights (`v1.1.0`)
- **DualSense (`0x0CE6`) Protocol Support**: Full WebHID & Python companion USB report `0x01` parsing, genuine Sony `GET 0x20` firmware verification, volatile-RAM center/range calibration (`SET 0x82`), and safety-gated permanent NVS flash commit (`SET 0x80` unlock → immediate re-lock).
- **Per-Game Profile Switcher & Windows System-Tray GUI**: Automatic Win32 foreground-process profile switching (`data/profiles/game_profiles.example.json`) plus a `pystray` + `Pillow` system-tray menu for 1-click profile switching, Pause/Resume, and live 1-Euro/ZUPT toggles (`--tray`).
- **Automated GitHub Release Packaging**: Tagging `v*.*.*` triggers `.github/workflows/release.yml`, verifying CI and publishing a standalone Windows x64 companion binary (`DualShock-AI-Companion-windows-x64.exe`), production web bundle `.zip`, and `SHA256SUMS.txt`.

## Roadmap
- [x] DualSense (`0x0CE6`) telemetry & calibration protocol support
- [x] Automated GitHub Release packaging with standalone Windows companion binary
- [x] Per-game profile switcher and system-tray GUI for the Windows Companion

## License

Released under the [MIT License](LICENSE). Hardware protocol insights inspired by the open-source [dualshock-tools](https://github.com/dualshock-tools/dualshock-tools.github.io) community.
