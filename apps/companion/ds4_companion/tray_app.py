"""
Windows System-Tray GUI for the DualShock AI Live Companion.
Uses pystray + Pillow (lazy-imported so CLI/headless tests stay dependency-light).
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field

from .game_profiles import GameProfileManager


@dataclass
class CompanionRuntimeState:
    profile_manager: GameProfileManager
    active_profile_name: str = "Default"
    active_game: str | None = None
    controller_name: str = "DualShock 4"
    one_euro: bool = True
    zupt: bool = False
    paused: bool = False
    hz: int = 0
    stop_event: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)


def _create_tray_icon_image(active: bool = True):
    """Generates a crisp 64x64 status icon in memory (no external .ico required)."""
    from PIL import Image, ImageDraw  # type: ignore[import-not-found]

    img = Image.new("RGBA", (64, 64), (15, 23, 42, 0))
    draw = ImageDraw.Draw(img)
    bg = (6, 182, 212, 255) if active else (113, 113, 122, 255)
    ring = (16, 185, 129, 255) if active else (161, 161, 170, 255)
    draw.ellipse((4, 4, 60, 60), fill=(9, 9, 11, 255), outline=bg, width=4)
    draw.ellipse((18, 18, 46, 46), outline=ring, width=3)
    draw.ellipse((28, 28, 36, 36), fill=ring)
    return img


def run_tray_icon(state: CompanionRuntimeState) -> bool:
    """
    Runs the Windows system-tray icon on the current thread (blocking until Quit).
    Returns False if pystray/Pillow are unavailable so caller can fall back cleanly.
    """
    try:
        import pystray  # type: ignore[import-not-found]
        from pystray import Menu, MenuItem  # type: ignore[import-not-found]
    except ImportError:
        print(
            "[WARN] System-tray GUI requires pystray and Pillow. "
            "Install with: pip install pystray Pillow"
        )
        return False

    def make_profile_action(profile_name: str):
        def _on_click(icon, _item):
            with state.lock:
                resolved = state.profile_manager.select_manual(profile_name)
                state.active_profile_name = resolved.entry.name
                state.one_euro = resolved.entry.one_euro
                state.zupt = resolved.entry.zupt
            icon.update_menu()

        return _on_click

    def make_profile_checked(profile_name: str):
        def _checked(_item):
            with state.lock:
                return state.active_profile_name == profile_name

        return _checked

    def toggle_auto_switch(icon, _item):
        with state.lock:
            state.profile_manager.set_auto_switch(not state.profile_manager.auto_switch)
        icon.update_menu()

    def toggle_one_euro(icon, _item):
        with state.lock:
            state.one_euro = not state.one_euro
        icon.update_menu()

    def toggle_zupt(icon, _item):
        with state.lock:
            state.zupt = not state.zupt
        icon.update_menu()

    def toggle_pause(icon, _item):
        with state.lock:
            state.paused = not state.paused
            paused = state.paused
        icon.icon = _create_tray_icon_image(active=not paused)
        icon.update_menu()

    def on_quit(icon, _item):
        state.stop_event.set()
        icon.stop()

    def status_label(_item) -> str:
        with state.lock:
            mode = "PAUSED" if state.paused else f"{state.hz} Hz"
            game = f" · {state.active_game}" if state.active_game else ""
            return f"{state.controller_name} ({mode}){game}"

    profile_items = [
        MenuItem(
            entry.name,
            make_profile_action(entry.name),
            checked=make_profile_checked(entry.name),
            radio=True,
        )
        for entry in state.profile_manager.entries
    ]

    menu = Menu(
        MenuItem(status_label, None, enabled=False),
        Menu.SEPARATOR,
        MenuItem("Profiles", Menu(*profile_items)),
        MenuItem(
            "Auto-Switch by Active Game",
            toggle_auto_switch,
            checked=lambda _item: state.profile_manager.auto_switch,
        ),
        Menu.SEPARATOR,
        MenuItem(
            "1-Euro Jitter Filter",
            toggle_one_euro,
            checked=lambda _item: state.one_euro,
        ),
        MenuItem(
            "ZUPT Slow-Drift Tracker",
            toggle_zupt,
            checked=lambda _item: state.zupt,
        ),
        MenuItem(
            "Pause Live Filter",
            toggle_pause,
            checked=lambda _item: state.paused,
        ),
        Menu.SEPARATOR,
        MenuItem("Quit Companion", on_quit),
    )

    icon = pystray.Icon(
        "DualShockAICompanion",
        _create_tray_icon_image(active=True),
        "DualShock AI Companion",
        menu,
    )
    icon.run()
    return True
