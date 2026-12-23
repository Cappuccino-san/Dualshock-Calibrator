"""
CLI & System-Tray entrypoint for the DualShock AI Calibrator Windows Companion.
Reads physical DualShock 4 (0x05C4/0x09CC) or DualSense (0x0CE6) at 250 Hz,
applies AI elliptical/radial deadzone + 1-Euro jitter filter (and optional ZUPT),
supports per-game profile auto-switching, and outputs to a ViGEmBus virtual gamepad.
"""

from __future__ import annotations

import argparse
import sys
import threading
import time

from .ds4_hid import Ds4HidReader
from .filters import (
    DeadzoneShape,
    OneEuroStickFilter,
    ZuptBiasTracker,
    apply_deadzone_filter,
)
from .game_profiles import GameProfileManager, get_foreground_process_name
from .tray_app import CompanionRuntimeState, run_tray_icon
from .virtual_pad import OutputMode, VirtualGamepadOutput


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="ds4_companion",
        description="Live AI elliptical deadzone & 1-Euro jitter filter companion for DS4 / DualSense.",
    )
    parser.add_argument(
        "--profile",
        type=str,
        default=None,
        help="Path to exported ds4_diagnostic_YYYY-MM-DD.json from the WebHID app.",
    )
    parser.add_argument(
        "--game-profiles",
        type=str,
        default=None,
        help="Path to per-game profile switcher JSON (see data/profiles/game_profiles.example.json).",
    )
    parser.add_argument(
        "--shape",
        choices=["elliptical", "radial", "axial"],
        default="elliptical",
        help="Deadzone geometry (default: elliptical).",
    )
    parser.add_argument(
        "--output",
        choices=["x360", "ds4"],
        default="x360",
        help="Virtual controller type exposed via ViGEmBus (default: x360).",
    )
    parser.add_argument(
        "--no-one-euro",
        action="store_true",
        help="Disable 1-Euro adaptive jitter low-pass filter.",
    )
    parser.add_argument(
        "--zupt",
        action="store_true",
        help="Enable experimental Zero-Velocity Update (ZUPT) slow thermal drift tracker.",
    )
    parser.add_argument(
        "--tray",
        action="store_true",
        help="Run with a Windows System-Tray GUI icon for live profile switching & toggles.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print live raw vs. AI-filtered coordinates in terminal without ViGEmBus output.",
    )
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="Disable live single-line stick telemetry readout in terminal.",
    )
    return parser.parse_args(argv)


def _run_polling_loop(
    reader: Ds4HidReader,
    vpad: VirtualGamepadOutput | None,
    runtime: CompanionRuntimeState,
    quiet: bool,
) -> None:
    l_euro = OneEuroStickFilter()
    r_euro = OneEuroStickFilter()
    l_zupt = ZuptBiasTracker()
    r_zupt = ZuptBiasTracker()

    last_print = 0.0
    last_game_poll = 0.0
    frame_count = 0
    rate_window_start = time.perf_counter()

    resolved = runtime.profile_manager.resolve_for_process(None)
    with runtime.lock:
        runtime.active_profile_name = resolved.entry.name

    while not runtime.stop_event.is_set():
        state = reader.read_state(timeout_ms=20)
        if state is None:
            continue

        now = time.perf_counter()
        frame_count += 1
        if now - rate_window_start >= 1.0:
            hz = int(round(frame_count / (now - rate_window_start)))
            with runtime.lock:
                runtime.hz = hz
            frame_count = 0
            rate_window_start = now

        # Poll foreground Windows process every 1.0s for per-game profile auto-switching
        if (now - last_game_poll) >= 1.0:
            last_game_poll = now
            exe = get_foreground_process_name()
            with runtime.lock:
                prev_name = runtime.active_profile_name
                resolved = runtime.profile_manager.resolve_for_process(exe)
                runtime.active_game = resolved.matched_exe
                if resolved.entry.name != prev_name:
                    runtime.active_profile_name = resolved.entry.name
                    runtime.one_euro = resolved.entry.one_euro
                    runtime.zupt = resolved.entry.zupt
                    if not quiet:
                        tag = f" ({resolved.matched_exe})" if resolved.matched_exe else ""
                        print(f"\n[PROFILE] Switched to '{resolved.entry.name}'{tag}")

        with runtime.lock:
            paused = runtime.paused
            use_one_euro = runtime.one_euro
            use_zupt = runtime.zupt
            current_hz = runtime.hz
            active_profile = resolved.profile

        lx, ly = state.lx, state.ly
        rx, ry = state.rx, state.ry

        if paused:
            flx, fly, frx, fry = lx, ly, rx, ry
        else:
            if use_one_euro:
                lx, ly = l_euro.filter(lx, ly, now)
                rx, ry = r_euro.filter(rx, ry, now)

            if use_zupt:
                lx, ly = l_zupt.update(lx, ly, now)
                rx, ry = r_zupt.update(rx, ry, now)

            flx, fly, _ = apply_deadzone_filter(lx, ly, active_profile.left)
            frx, fry, _ = apply_deadzone_filter(rx, ry, active_profile.right)

        if vpad is not None:
            vpad.update(state, flx, fly, frx, fry)

        if not quiet and (now - last_print) >= 0.1:
            last_print = now
            status = "PAUSED" if paused else f"{current_hz:3d}Hz"
            sys.stdout.write(
                f"\rL({state.lx:+.2f},{state.ly:+.2f})->({flx:+.2f},{fly:+.2f}) | "
                f"R({state.rx:+.2f},{state.ry:+.2f})->({frx:+.2f},{fry:+.2f}) | {status}  "
            )
            sys.stdout.flush()


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    shape: DeadzoneShape = args.shape
    output_mode: OutputMode = args.output

    if args.game_profiles:
        manager = GameProfileManager.from_json_file(args.game_profiles)
    else:
        manager = GameProfileManager.from_default(
            profile_path=args.profile,
            shape=shape,
            one_euro=not args.no_one_euro,
            zupt=args.zupt,
        )

    initial = manager.resolve_for_process(None)
    profile = initial.profile

    print("============================================================")
    print("  DualShock AI Calibrator v1.1 — Windows Live Companion")
    print("============================================================")
    print(f"  Profile : {initial.entry.name} ({profile.source_name} / {profile.preset})")
    print(
        f"  Left DZ : {profile.left.shape} "
        f"(R={profile.left.radial*100:.1f}%, X={profile.left.elliptical_x*100:.1f}%, "
        f"Y={profile.left.elliptical_y*100:.1f}%, gamma={profile.left.curve_gamma:.2f})"
    )
    print(
        f"  Right DZ: {profile.right.shape} "
        f"(R={profile.right.radial*100:.1f}%, X={profile.right.elliptical_x*100:.1f}%, "
        f"Y={profile.right.elliptical_y*100:.1f}%, gamma={profile.right.curve_gamma:.2f})"
    )
    print(
        f"  Filters : 1-Euro={'ON' if initial.entry.one_euro else 'OFF'} | "
        f"ZUPT={'ON' if initial.entry.zupt else 'OFF'} | "
        f"Auto-Game={'ON' if manager.auto_switch else 'OFF'} | "
        f"Output={'DRY-RUN' if args.dry_run else output_mode.upper()}"
    )
    print("  Press Ctrl+C (or Tray -> Quit) to stop cleanly.")
    print("============================================================")

    reader = Ds4HidReader()
    vpad: VirtualGamepadOutput | None = None

    try:
        vid, pid = reader.open()
        print(f"[OK] Connected {reader.controller_name} (0x{vid:04X}:0x{pid:04X})")
        if not args.dry_run:
            vpad = VirtualGamepadOutput(mode=output_mode)
            print(f"[OK] Virtual {output_mode.upper()} controller active via ViGEmBus.")

        runtime = CompanionRuntimeState(
            profile_manager=manager,
            active_profile_name=initial.entry.name,
            controller_name=reader.controller_name,
            one_euro=initial.entry.one_euro,
            zupt=initial.entry.zupt,
        )

        if args.tray:
            worker = threading.Thread(
                target=_run_polling_loop,
                args=(reader, vpad, runtime, True),
                daemon=True,
            )
            worker.start()
            print("[OK] System-Tray GUI active. Right-click the tray icon to switch profiles.")
            tray_ok = run_tray_icon(runtime)
            if not tray_ok:
                # Fallback to waiting on worker if pystray/Pillow unavailable
                while worker.is_alive():
                    worker.join(timeout=0.5)
            else:
                runtime.stop_event.set()
                worker.join(timeout=2.0)
        else:
            _run_polling_loop(reader, vpad, runtime, args.quiet)

    except KeyboardInterrupt:
        print("\n[INFO] Shutting down DualShock AI Companion...")
    except Exception as exc:
        print(f"\n[ERROR] {exc}", file=sys.stderr)
        return 1
    finally:
        if vpad is not None:
            vpad.close()
        reader.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
