# DualShock AI Calibrator — Windows Live Companion (Phase 6)

Lightweight Windows companion that reads your DualShock 4 over USB at 250 Hz, applies the **AI elliptical/radial deadzone**, **1-Euro jitter filter**, and optional **ZUPT slow-drift tracker** from your exported `.json` diagnostic snapshot, and exposes a clean virtual Xbox 360 or DualShock 4 controller to PC games via **ViGEmBus**.

## Prerequisites (Windows 10/11)
1. **Python 3.10+** (verified on Python 3.13)
2. **ViGEmBus Driver** (installed automatically by `vgamepad` on first run, or install directly from the ViGEmBus release page)
3. **HidHide (Recommended):** Hide the physical DualShock 4 from games while allowing `python.exe` to read it, preventing double-input in games that read both raw HID and virtual XInput.

## Install & Run
```powershell
cd D:\SN850X\Home\Documents\Projects\Dualshock-Calibrator\apps\companion
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 1. Dry-run test (no ViGEmBus required — prints live Raw vs. AI-Filtered sticks)
py -m ds4_companion --profile ..\..\ds4_diagnostic_2026-12-22.json --dry-run

# 2. Live Virtual Xbox 360 Controller with AI Elliptical Deadzone + 1-Euro Filter
py -m ds4_companion --profile ..\..\ds4_diagnostic_2026-12-22.json --shape elliptical --output x360

# 3. Optional: Enable ZUPT slow thermal drift tracking or virtual DS4 output
py -m ds4_companion --profile ..\..\ds4_diagnostic_2026-12-22.json --output ds4 --zupt
```

## Run Unit Tests
```powershell
cd D:\SN850X\Home\Documents\Projects\Dualshock-Calibrator\apps\companion
py -m unittest discover -s tests -v
```

## Anti-Cheat Safety Note
- **Hardware NVS Calibration (WebHID App)** modifies only the controller's onboard calibration registers and runs zero background software—100% safe with all anti-cheats.
- **This Live ViGEmBus Companion** emulates a virtual controller at the Windows driver layer. Some strict kernel-level competitive anti-cheats (e.g., Vanguard, Ricochet) may block virtual controllers—press `Ctrl+C` to stop the companion before launching those titles and rely on your hardware NVS calibration + in-game deadzones instead.
