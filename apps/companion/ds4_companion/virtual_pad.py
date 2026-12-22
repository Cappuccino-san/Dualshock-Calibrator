"""
ViGEmBus virtual gamepad output driver (Xbox 360 or DualShock 4 emulation) via vgamepad.
"""

from __future__ import annotations

from typing import Literal

from .ds4_hid import Ds4State

OutputMode = Literal["x360", "ds4"]


class VirtualGamepadOutput:
    def __init__(self, mode: OutputMode = "x360") -> None:
        import vgamepad as vg  # type: ignore[import-not-found]

        self._vg = vg
        self.mode = mode
        if mode == "ds4":
            self._pad = vg.VDS4Gamepad()
        else:
            self._pad = vg.VX360Gamepad()

    def update(
        self,
        state: Ds4State,
        lx: float,
        ly: float,
        rx: float,
        ry: float,
    ) -> None:
        vg = self._vg
        pad = self._pad
        pad.reset()

        if self.mode == "x360":
            # Note: Xbox 360 Y-axis is inverted relative to DS4 HID (+Y is Up on X360)
            pad.left_joystick_float(x_value_float=lx, y_value_float=-ly)
            pad.right_joystick_float(x_value_float=rx, y_value_float=-ry)
            pad.left_trigger(value=state.l2)
            pad.right_trigger(value=state.r2)

            btn_map = [
                (state.cross, vg.XUSB_BUTTON.XUSB_GAMEPAD_A),
                (state.circle, vg.XUSB_BUTTON.XUSB_GAMEPAD_B),
                (state.square, vg.XUSB_BUTTON.XUSB_GAMEPAD_X),
                (state.triangle, vg.XUSB_BUTTON.XUSB_GAMEPAD_Y),
                (state.l1, vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_SHOULDER),
                (state.r1, vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_SHOULDER),
                (state.share, vg.XUSB_BUTTON.XUSB_GAMEPAD_BACK),
                (state.options, vg.XUSB_BUTTON.XUSB_GAMEPAD_START),
                (state.l3, vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_THUMB),
                (state.r3, vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_THUMB),
                (state.ps, vg.XUSB_BUTTON.XUSB_GAMEPAD_GUIDE),
            ]
            for pressed, btn in btn_map:
                if pressed:
                    pad.press_button(button=btn)

            if state.dpad in (7, 0, 1):
                pad.press_button(button=vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_UP)
            if state.dpad in (1, 2, 3):
                pad.press_button(button=vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_RIGHT)
            if state.dpad in (3, 4, 5):
                pad.press_button(button=vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_DOWN)
            if state.dpad in (5, 6, 7):
                pad.press_button(button=vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_LEFT)
        else:
            pad.left_joystick_float(x_value_float=lx, y_value_float=ly)
            pad.right_joystick_float(x_value_float=rx, y_value_float=ry)
            pad.left_trigger(value=state.l2)
            pad.right_trigger(value=state.r2)

            ds4_map = [
                (state.cross, vg.DS4_BUTTONS.DS4_BUTTON_CROSS),
                (state.circle, vg.DS4_BUTTONS.DS4_BUTTON_CIRCLE),
                (state.square, vg.DS4_BUTTONS.DS4_BUTTON_SQUARE),
                (state.triangle, vg.DS4_BUTTONS.DS4_BUTTON_TRIANGLE),
                (state.l1, vg.DS4_BUTTONS.DS4_BUTTON_SHOULDER_LEFT),
                (state.r1, vg.DS4_BUTTONS.DS4_BUTTON_SHOULDER_RIGHT),
                (state.share, vg.DS4_BUTTONS.DS4_BUTTON_SHARE),
                (state.options, vg.DS4_BUTTONS.DS4_BUTTON_OPTIONS),
                (state.l3, vg.DS4_BUTTONS.DS4_BUTTON_THUMB_LEFT),
                (state.r3, vg.DS4_BUTTONS.DS4_BUTTON_THUMB_RIGHT),
            ]
            for pressed, btn in ds4_map:
                if pressed:
                    pad.press_button(button=btn)

            dpad_lookup = {
                0: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTH,
                1: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTHEAST,
                2: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_EAST,
                3: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTHEAST,
                4: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTH,
                5: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTHWEST,
                6: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_WEST,
                7: vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTHWEST,
            }
            pad.directional_pad(
                direction=dpad_lookup.get(
                    state.dpad, vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NONE
                )
            )

        pad.update()

    def close(self) -> None:
        self._pad.reset()
        self._pad.update()
