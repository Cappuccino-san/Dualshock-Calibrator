"""
CLI entrypoint for the DualShock AI Calibrator Windows Companion.
Reads physical DS4 at 250 Hz, applies AI elliptical/radial deadzone + 1-Euro jitter filter
(and optional ZUPT slow-drift tracker), and outputs to a ViGEmBus virtual gamepad.
"""

from __future__ import annotations

import argparse
import sys
import time

from .ds4_hid import Ds4HidReader
from .filters import (
    DeadzoneShape,
    OneEuroStickFilter,
    ZuptBiasTracker,
    apply_deadzone_filter,
)
from .profile_loader import default_profile, load_snapshot_profile
from .virtual_pad import OutputMode, VirtualGamepadOutput


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="ds4_companion",
        description="Live AI elliptical deadzone & 1-Euro jitter filter companion for DualShock 4.",
    )
    parser.add_argument(
        "--profile",
        type=str,
        default=None,
        help="Path to exported ds4_diagnostic_YYYY-MM-DD.json from the WebHID app.",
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


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    shape: DeadzoneShape = args.shape
    output_mode: OutputMode = args.output

    profile = (
        load_snapshot_profile(args.profile, shape=shape)
        if args.profile
        else default_profile(shape=shape)
    )

    print("============================================================")
    print("  DualShock AI Calibrator — Windows Live Filter Companion")
    print("============================================================")
    print(f"  Profile : {profile.source_name} ({profile.preset})")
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
        f"  Filters : 1-Euro={'OFF' if args.no_one_euro else 'ON'} | "
        f"ZUPT={'ON' if args.zupt else 'OFF'} | Output={'DRY-RUN' if args.dry_run else output_mode.upper()}"
    )
    print("  Press Ctrl+C to stop cleanly.")
    print("============================================================")

    reader = Ds4HidReader()
    vpad: VirtualGamepadOutput | None = None

    try:
        vid, pid = reader.open()
        print(f"[OK] Connected DualShock 4 (0x{vid:04X}:0x{pid:04X})")
        if not args.dry_run:
            vpad = VirtualGamepadOutput(mode=output_mode)
            print(f"[OK] Virtual {output_mode.upper()} controller active via ViGEmBus.")
            print("[INFO] Live raw -> AI-filtered virtual stick output:")

        l_euro = OneEuroStickFilter()
        r_euro = OneEuroStickFilter()
        l_zupt = ZuptBiasTracker()
        r_zupt = ZuptBiasTracker()

        last_print = 0.0
        frame_count = 0
        rate_window_start = time.perf_counter()
        hz = 0

        while True:
            state = reader.read_state(timeout_ms=20)
            if state is None:
                continue

            now = time.perf_counter()
            frame_count += 1
            if now - rate_window_start >= 1.0:
                hz = int(round(frame_count / (now - rate_window_start)))
                frame_count = 0
                rate_window_start = now

            lx, ly = state.lx, state.ly
            rx, ry = state.rx, state.ry

            if not args.no_one_euro:
                lx, ly = l_euro.filter(lx, ly, now)
                rx, ry = r_euro.filter(rx, ry, now)

            if args.zupt:
                lx, ly = l_zupt.update(lx, ly, now)
                rx, ry = r_zupt.update(rx, ry, now)

            flx, fly, _ = apply_deadzone_filter(lx, ly, profile.left)
            frx, fry, _ = apply_deadzone_filter(rx, ry, profile.right)

            if vpad is not None:
                vpad.update(state, flx, fly, frx, fry)

            if not args.quiet and (now - last_print) >= 0.1:
                last_print = now
                sys.stdout.write(
                    f"\rL({state.lx:+.2f},{state.ly:+.2f})->({flx:+.2f},{fly:+.2f}) | "
                    f"R({state.rx:+.2f},{state.ry:+.2f})->({frx:+.2f},{fry:+.2f}) | {hz:3d}Hz  "
                )
                sys.stdout.flush()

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
