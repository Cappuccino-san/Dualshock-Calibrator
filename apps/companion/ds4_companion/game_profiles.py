"""
Per-game profile switcher and Windows foreground process detector.
Uses pure Python stdlib + ctypes Win32 APIs (zero extra runtime dependencies).
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

from .filters import DeadzoneShape
from .profile_loader import CompanionProfile, default_profile, load_snapshot_profile


@dataclass
class GameProfileEntry:
    name: str
    executables: list[str] = field(default_factory=list)
    profile_path: str | None = None
    shape: DeadzoneShape = "elliptical"
    one_euro: bool = True
    zupt: bool = False


@dataclass
class ResolvedGameProfile:
    entry: GameProfileEntry
    profile: CompanionProfile
    matched_exe: str | None = None


def get_foreground_process_name() -> str | None:
    """
    Returns the lowercase executable name (e.g. 'r5apex.exe') of the active
    Windows foreground window, or None on non-Windows platforms / errors.
    """
    if sys.platform != "win32":
        return None

    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return None

        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if not pid.value:
            return None

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
        if not handle:
            return None

        try:
            buf_len = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(buf_len.value)
            if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(buf_len)):
                return Path(buf.value).name.lower()
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        return None

    return None


class GameProfileManager:
    """
    Manages a default profile plus optional per-game executable mappings.
    Supports automatic foreground-process switching and manual tray overrides.
    """

    def __init__(
        self,
        entries: list[GameProfileEntry],
        base_dir: Path | None = None,
        auto_switch: bool = True,
    ) -> None:
        if not entries:
            entries = [GameProfileEntry(name="Default")]
        self._entries = entries
        self._base_dir = base_dir or Path.cwd()
        self._auto_switch = auto_switch
        self._manual_profile_name: str | None = None
        self._cache: dict[str, CompanionProfile] = {}

    @classmethod
    def from_default(
        cls,
        profile_path: str | None = None,
        shape: DeadzoneShape = "elliptical",
        one_euro: bool = True,
        zupt: bool = False,
    ) -> GameProfileManager:
        entries = [
            GameProfileEntry(
                name="Default",
                executables=[],
                profile_path=profile_path,
                shape=shape,
                one_euro=one_euro,
                zupt=zupt,
            )
        ]
        return cls(entries=entries, auto_switch=False)

    @classmethod
    def from_json_file(cls, path: str | Path) -> GameProfileManager:
        cfg_path = Path(path).resolve()
        raw = json.loads(cfg_path.read_text(encoding="utf-8"))
        auto_switch = bool(raw.get("autoSwitch", True))

        entries: list[GameProfileEntry] = []
        for item in raw.get("profiles", []):
            name = str(item.get("name") or "Unnamed")
            exes = [str(e).strip().lower() for e in item.get("executables", []) if str(e).strip()]
            shape_raw = str(item.get("shape", "elliptical")).lower()
            shape: DeadzoneShape = (
                shape_raw if shape_raw in ("elliptical", "radial", "axial") else "elliptical"
            )  # type: ignore[assignment]
            entries.append(
                GameProfileEntry(
                    name=name,
                    executables=exes,
                    profile_path=item.get("profilePath") or None,
                    shape=shape,
                    one_euro=bool(item.get("oneEuro", True)),
                    zupt=bool(item.get("zupt", False)),
                )
            )

        if not entries:
            entries.append(GameProfileEntry(name="Default"))

        return cls(entries=entries, base_dir=cfg_path.parent, auto_switch=auto_switch)

    @property
    def entries(self) -> list[GameProfileEntry]:
        return list(self._entries)

    @property
    def auto_switch(self) -> bool:
        return self._auto_switch

    def set_auto_switch(self, enabled: bool) -> None:
        self._auto_switch = enabled
        if enabled:
            self._manual_profile_name = None

    def select_manual(self, name: str) -> ResolvedGameProfile:
        self._auto_switch = False
        self._manual_profile_name = name
        return self.resolve_for_process(None)

    def _load_profile(self, entry: GameProfileEntry) -> CompanionProfile:
        if entry.name in self._cache:
            return self._cache[entry.name]

        if entry.profile_path:
            p = Path(entry.profile_path)
            if not p.is_absolute():
                p = (self._base_dir / p).resolve()
            if p.exists():
                loaded = load_snapshot_profile(p, shape=entry.shape)
                self._cache[entry.name] = loaded
                return loaded

        fallback = default_profile(shape=entry.shape)
        self._cache[entry.name] = fallback
        return fallback

    def resolve_for_process(self, exe_name: str | None) -> ResolvedGameProfile:
        # Manual override takes priority when auto-switch is off
        if not self._auto_switch and self._manual_profile_name:
            for entry in self._entries:
                if entry.name == self._manual_profile_name:
                    return ResolvedGameProfile(
                        entry=entry,
                        profile=self._load_profile(entry),
                        matched_exe=None,
                    )

        # Auto-match foreground process name (case-insensitive)
        if self._auto_switch and exe_name:
            normalized = exe_name.strip().lower()
            for entry in self._entries:
                if normalized in entry.executables:
                    return ResolvedGameProfile(
                        entry=entry,
                        profile=self._load_profile(entry),
                        matched_exe=normalized,
                    )

        # Fallback to first entry (Default)
        default_entry = self._entries[0]
        return ResolvedGameProfile(
            entry=default_entry,
            profile=self._load_profile(default_entry),
            matched_exe=None,
        )
