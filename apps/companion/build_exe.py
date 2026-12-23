"""
Build helper for packaging the DualShock AI Companion as a standalone Windows x64 executable.
Used both locally and by .github/workflows/release.yml.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path


def main() -> int:
    companion_dir = Path(__file__).resolve().parent
    entry = companion_dir / "ds4_companion" / "__main__.py"
    dist_dir = companion_dir / "dist"

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "DualShock-AI-Companion-windows-x64",
        "--distpath",
        str(dist_dir),
        "--collect-binaries",
        "vgamepad",
        "--collect-binaries",
        "hid",
        "--hidden-import",
        "pystray._win32",
        str(entry),
    ]

    print("[BUILD] Running:", " ".join(cmd))
    subprocess.run(cmd, cwd=str(companion_dir), check=True)
    exe_path = dist_dir / "DualShock-AI-Companion-windows-x64.exe"
    if not exe_path.exists():
        raise FileNotFoundError(f"Expected binary not found: {exe_path}")
    print(f"[OK] Built standalone companion binary: {exe_path} ({exe_path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
