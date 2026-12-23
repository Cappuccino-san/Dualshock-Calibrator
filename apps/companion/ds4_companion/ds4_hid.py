"""
DualShock 4 & DualSense USB HID Report 0x01 reader using hidapi.
"""

from __future__ import annotations

from dataclasses import dataclass

SONY_VENDOR_ID = 0x054C
DS4_PRODUCT_IDS = (0x05C4, 0x09CC)  # DS4 v1, DS4 v2
DUALSENSE_PRODUCT_IDS = (0x0CE6,)  # DualSense (PS5 standard)
SUPPORTED_PRODUCT_IDS = DS4_PRODUCT_IDS + DUALSENSE_PRODUCT_IDS


@dataclass
class Ds4State:
    lx: float  # -1.0 .. +1.0
    ly: float  # -1.0 .. +1.0 (negative = up, positive = down)
    rx: float
    ry: float
    l2: int  # 0..255
    r2: int  # 0..255
    dpad: int  # 0..7 (0=N, 2=E, 4=S, 6=W, 8=released)
    square: bool
    cross: bool
    circle: bool
    triangle: bool
    l1: bool
    r1: bool
    l2_btn: bool
    r2_btn: bool
    share: bool
    options: bool
    l3: bool
    r3: bool
    ps: bool
    touchpad: bool


def normalize_axis(raw_byte: int) -> float:
    return (max(0, min(255, raw_byte)) - 127.5) / 127.5


def parse_ds4_usb_report(report: bytes | list[int]) -> Ds4State | None:
    """
    Parses a 64-byte DS4 USB Input Report (byte 0 == 0x01).
    """
    if len(report) < 10 or report[0] != 0x01:
        return None

    lx = normalize_axis(report[1])
    ly = normalize_axis(report[2])
    rx = normalize_axis(report[3])
    ry = normalize_axis(report[4])

    b5 = report[5]
    b6 = report[6]
    b7 = report[7]

    dpad = b5 & 0x0F
    return Ds4State(
        lx=lx,
        ly=ly,
        rx=rx,
        ry=ry,
        l2=report[8],
        r2=report[9],
        dpad=dpad,
        square=bool(b5 & 0x10),
        cross=bool(b5 & 0x20),
        circle=bool(b5 & 0x40),
        triangle=bool(b5 & 0x80),
        l1=bool(b6 & 0x01),
        r1=bool(b6 & 0x02),
        l2_btn=bool(b6 & 0x04),
        r2_btn=bool(b6 & 0x08),
        share=bool(b6 & 0x10),
        options=bool(b6 & 0x20),
        l3=bool(b6 & 0x40),
        r3=bool(b6 & 0x80),
        ps=bool(b7 & 0x01),
        touchpad=bool(b7 & 0x02),
    )


def parse_dualsense_usb_report(report: bytes | list[int]) -> Ds4State | None:
    """
    Parses a 64-byte DualSense (0x0CE6) USB Input Report (byte 0 == 0x01).
    Layout: 1..4 = LX, LY, RX, RY; 5..6 = L2, R2; 8..10 = buttons[0..2].
    """
    if len(report) < 11 or report[0] != 0x01:
        return None

    lx = normalize_axis(report[1])
    ly = normalize_axis(report[2])
    rx = normalize_axis(report[3])
    ry = normalize_axis(report[4])

    l2 = report[5]
    r2 = report[6]
    b8 = report[8]
    b9 = report[9]
    b10 = report[10]

    dpad = b8 & 0x0F
    return Ds4State(
        lx=lx,
        ly=ly,
        rx=rx,
        ry=ry,
        l2=l2,
        r2=r2,
        dpad=dpad,
        square=bool(b8 & 0x10),
        cross=bool(b8 & 0x20),
        circle=bool(b8 & 0x40),
        triangle=bool(b8 & 0x80),
        l1=bool(b9 & 0x01),
        r1=bool(b9 & 0x02),
        l2_btn=bool(b9 & 0x04),
        r2_btn=bool(b9 & 0x08),
        share=bool(b9 & 0x10),
        options=bool(b9 & 0x20),
        l3=bool(b9 & 0x40),
        r3=bool(b9 & 0x80),
        ps=bool(b10 & 0x01),
        touchpad=bool(b10 & 0x02),
    )


class Ds4HidReader:
    def __init__(self) -> None:
        self._dev = None
        self._product_id: int | None = None

    @property
    def is_dualsense(self) -> bool:
        return self._product_id in DUALSENSE_PRODUCT_IDS

    @property
    def controller_name(self) -> str:
        if self._product_id in DUALSENSE_PRODUCT_IDS:
            return "DualSense"
        return "DualShock 4"

    def open(self) -> tuple[int, int]:
        import hid  # type: ignore[import-not-found]

        for pid in SUPPORTED_PRODUCT_IDS:
            devices = hid.enumerate(SONY_VENDOR_ID, pid)
            if devices:
                dev = hid.device()
                dev.open_path(devices[0]["path"])
                dev.set_nonblocking(False)
                self._dev = dev
                self._product_id = pid
                return SONY_VENDOR_ID, pid

        raise RuntimeError(
            "No Sony DualShock 4 (0x05C4/0x09CC) or DualSense (0x0CE6) found. "
            "Connect via USB data cable and try again."
        )

    def read_state(self, timeout_ms: int = 20) -> Ds4State | None:
        if self._dev is None:
            return None
        data = self._dev.read(64, timeout_ms)
        if not data:
            return None
        if self.is_dualsense:
            return parse_dualsense_usb_report(data)
        return parse_ds4_usb_report(data)

    def close(self) -> None:
        if self._dev is not None:
            try:
                self._dev.close()
            finally:
                self._dev = None
                self._product_id = None
