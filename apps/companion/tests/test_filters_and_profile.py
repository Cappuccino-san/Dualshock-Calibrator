import json
import tempfile
import unittest
from pathlib import Path

from ds4_companion.ds4_hid import parse_ds4_usb_report, parse_dualsense_usb_report
from ds4_companion.filters import (
    DeadzoneConfig,
    OneEuroStickFilter,
    ZuptBiasTracker,
    apply_deadzone_filter,
)
from ds4_companion.game_profiles import GameProfileManager
from ds4_companion.profile_loader import load_snapshot_profile


class TestCompanionFiltersAndProfile(unittest.TestCase):
    def test_elliptical_deadzone_suppresses_drift_and_preserves_outer_range(self) -> None:
        cfg = DeadzoneConfig(
            shape="elliptical",
            radial=0.08,
            elliptical_x=0.08,
            elliptical_y=0.04,
            curve_gamma=1.0,
        )
        # Inside asymmetric ellipse
        ox, oy, in_dz = apply_deadzone_filter(0.06, 0.01, cfg)
        self.assertTrue(in_dz)
        self.assertEqual((ox, oy), (0.0, 0.0))

        # Outside on Y axis (even though < 0.08 radial!)
        ox, oy, in_dz = apply_deadzone_filter(0.0, 0.06, cfg)
        self.assertFalse(in_dz)
        self.assertGreater(oy, 0.0)

        # Full outer deflection reaches 1.0 cleanly
        ox, oy, in_dz = apply_deadzone_filter(1.0, 0.0, cfg)
        self.assertFalse(in_dz)
        self.assertAlmostEqual(ox, 1.0, places=3)

    def test_one_euro_dampens_high_frequency_jitter(self) -> None:
        filt = OneEuroStickFilter(min_cutoff=4.0, beta=15.0)
        fx, fy = 0.0, 0.0
        for i in range(40):
            v = 0.02 if i % 2 == 0 else -0.02
            fx, fy = filt.filter(v, -v, i * 0.004)
        self.assertLess(abs(fx), 0.015)
        self.assertLess(abs(fy), 0.015)

    def test_zupt_tracks_steady_bias_only_when_still(self) -> None:
        zupt = ZuptBiasTracker(alpha=0.05, settle_sec=0.2)
        for i in range(120):
            zupt.update(0.06, -0.04, i * 0.01)
        self.assertGreater(zupt.bias_x, 0.03)
        self.assertLess(zupt.bias_y, -0.02)

    def test_parse_ds4_usb_report_01(self) -> None:
        report = bytearray(64)
        report[0] = 0x01
        report[1] = 255  # LX = +1.0
        report[2] = 0    # LY = -1.0
        report[3] = 128
        report[4] = 128
        report[5] = 0x20 | 0x08  # Cross pressed, D-pad released
        report[8] = 200  # L2
        report[9] = 150  # R2

        state = parse_ds4_usb_report(bytes(report))
        self.assertIsNotNone(state)
        assert state is not None
        self.assertAlmostEqual(state.lx, 1.0, places=4)
        self.assertAlmostEqual(state.ly, -1.0, places=4)
        self.assertTrue(state.cross)
        self.assertEqual(state.l2, 200)
        self.assertEqual(state.r2, 150)

    def test_parse_dualsense_usb_report_01(self) -> None:
        report = bytearray(64)
        report[0] = 0x01
        report[1] = 0    # LX = -1.0
        report[2] = 255  # LY = +1.0
        report[3] = 128
        report[4] = 128
        report[5] = 220  # L2 analog
        report[6] = 110  # R2 analog
        report[8] = 0x40 | 0x02  # Circle pressed, D-pad East
        report[9] = 0x01 | 0x20  # L1 + Options
        report[10] = 0x01  # PS button

        state = parse_dualsense_usb_report(bytes(report))
        self.assertIsNotNone(state)
        assert state is not None
        self.assertAlmostEqual(state.lx, -1.0, places=4)
        self.assertAlmostEqual(state.ly, 1.0, places=4)
        self.assertEqual(state.l2, 220)
        self.assertEqual(state.r2, 110)
        self.assertTrue(state.circle)
        self.assertEqual(state.dpad, 2)
        self.assertTrue(state.l1)
        self.assertTrue(state.options)
        self.assertTrue(state.ps)

    def test_load_exported_web_snapshot_json(self) -> None:
        sample = {
            "schemaVersion": "1.0.0",
            "preset": "balanced",
            "sticks": {
                "left": {
                    "deadzone": {
                        "radial": 0.075,
                        "ellipticalX": 0.082,
                        "ellipticalY": 0.041,
                        "curveGamma": 1.1,
                    }
                },
                "right": {
                    "deadzone": {
                        "radial": 0.035,
                        "ellipticalX": 0.036,
                        "ellipticalY": 0.032,
                        "curveGamma": 1.0,
                    }
                },
            },
        }
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "ds4_diagnostic.json"
            p.write_text(json.dumps(sample), encoding="utf-8")
            prof = load_snapshot_profile(p, shape="elliptical")
            self.assertEqual(prof.preset, "balanced")
            self.assertAlmostEqual(prof.left.elliptical_x, 0.082)
            self.assertAlmostEqual(prof.left.elliptical_y, 0.041)
            self.assertAlmostEqual(prof.right.radial, 0.035)

    def test_game_profile_manager_auto_switch_and_manual_override(self) -> None:
        cfg = {
            "autoSwitch": True,
            "profiles": [
                {"name": "Default", "executables": [], "shape": "elliptical", "oneEuro": True, "zupt": False},
                {"name": "FPS", "executables": ["r5apex.exe", "cod.exe"], "shape": "elliptical", "oneEuro": False, "zupt": False},
                {"name": "Racing", "executables": ["rocketleague.exe"], "shape": "radial", "oneEuro": True, "zupt": True},
            ],
        }
        with tempfile.TemporaryDirectory() as tmp:
            cfg_path = Path(tmp) / "game_profiles.json"
            cfg_path.write_text(json.dumps(cfg), encoding="utf-8")
            mgr = GameProfileManager.from_json_file(cfg_path)

            # Case-insensitive foreground match
            r1 = mgr.resolve_for_process("R5Apex.EXE")
            self.assertEqual(r1.entry.name, "FPS")
            self.assertEqual(r1.matched_exe, "r5apex.exe")
            self.assertFalse(r1.entry.one_euro)

            # Unknown process falls back to Default
            r2 = mgr.resolve_for_process("notepad.exe")
            self.assertEqual(r2.entry.name, "Default")
            self.assertIsNone(r2.matched_exe)

            # Manual override disables auto-switch
            r3 = mgr.select_manual("Racing")
            self.assertEqual(r3.entry.name, "Racing")
            self.assertFalse(mgr.auto_switch)
            self.assertTrue(r3.entry.zupt)

            # Re-enabling auto-switch restores process matching
            mgr.set_auto_switch(True)
            r4 = mgr.resolve_for_process("RocketLeague.exe")
            self.assertEqual(r4.entry.name, "Racing")
            self.assertEqual(r4.matched_exe, "rocketleague.exe")


if __name__ == "__main__":
    unittest.main()
