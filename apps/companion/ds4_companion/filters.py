"""
Real-time AI deadzone, scaled rescaling curve, 1-Euro jitter filter,
and Zero-Velocity Update (ZUPT) slow-drift bias tracker.

Maintains mathematical parity with packages/core/src/ai/deadzoneOptimizer.ts.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

DeadzoneShape = Literal["elliptical", "radial", "axial"]


@dataclass(frozen=True)
class DeadzoneConfig:
    shape: DeadzoneShape = "elliptical"
    radial: float = 0.05
    elliptical_x: float = 0.05
    elliptical_y: float = 0.05
    curve_gamma: float = 1.0
    center_trim_x: float = 0.0
    center_trim_y: float = 0.0


def apply_deadzone_filter(
    x: float, y: float, config: DeadzoneConfig
) -> tuple[float, float, bool]:
    """
    Applies elliptical, radial, or axial deadzone with smooth scaled rescaling
    so outer range reaches 1.0 cleanly with zero jump at the deadzone boundary.

    Returns: (out_x, out_y, in_deadzone)
    """
    tx = x - config.center_trim_x
    ty = y - config.center_trim_y
    gamma = max(0.5, min(2.5, config.curve_gamma))

    if config.shape == "axial":
        def _scale_axis(val: float, dz: float) -> float:
            mag = abs(val)
            if mag <= dz:
                return 0.0
            norm = min(1.0, (mag - dz) / max(1e-4, 1.0 - dz))
            return math.copysign(norm**gamma, val)

        ox = _scale_axis(tx, config.elliptical_x)
        oy = _scale_axis(ty, config.elliptical_y)
        return ox, oy, (ox == 0.0 and oy == 0.0)

    if config.shape == "elliptical":
        dx = max(1e-4, config.elliptical_x)
        dy = max(1e-4, config.elliptical_y)
        ellip_dist = math.hypot(tx / dx, ty / dy)
        if ellip_dist <= 1.0:
            return 0.0, 0.0, True

        r = math.hypot(tx, ty)
        if r == 0.0:
            return 0.0, 0.0, True
        ux = tx / r
        uy = ty / r
        boundary_r = 1.0 / math.hypot(ux / dx, uy / dy)
        scaled_r = min(1.0, max(0.0, (r - boundary_r) / max(1e-4, 1.0 - boundary_r)))
        curved_r = scaled_r**gamma
        return ux * curved_r, uy * curved_r, False

    # Default: Scaled Radial Deadzone
    r = math.hypot(tx, ty)
    dz = config.radial
    if r <= dz or r == 0.0:
        return 0.0, 0.0, True
    scaled_r = min(1.0, (r - dz) / max(1e-4, 1.0 - dz))
    curved_r = scaled_r**gamma
    return (tx / r) * curved_r, (ty / r) * curved_r, False


class OneEuroStickFilter:
    """
    Adaptive low-pass filter that suppresses potentiometer jitter at low velocities
    while dropping lag to near-zero during fast flicks and aiming sweeps.
    """

    def __init__(
        self, min_cutoff: float = 4.5, beta: float = 18.0, d_cutoff: float = 1.0
    ) -> None:
        self.min_cutoff = min_cutoff
        self.beta = beta
        self.d_cutoff = d_cutoff
        self._prev_x = 0.0
        self._prev_y = 0.0
        self._prev_dx = 0.0
        self._prev_dy = 0.0
        self._last_ts: float | None = None

    def reset(self) -> None:
        self._prev_x = 0.0
        self._prev_y = 0.0
        self._prev_dx = 0.0
        self._prev_dy = 0.0
        self._last_ts = None

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2.0 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / max(1e-4, dt))

    def filter(self, x: float, y: float, timestamp_sec: float) -> tuple[float, float]:
        if self._last_ts is None:
            self._prev_x = x
            self._prev_y = y
            self._last_ts = timestamp_sec
            return x, y

        dt = max(0.001, min(0.1, timestamp_sec - self._last_ts))
        self._last_ts = timestamp_sec

        a_d = self._alpha(self.d_cutoff, dt)
        dx = (x - self._prev_x) / dt
        dy = (y - self._prev_y) / dt
        edx = a_d * dx + (1.0 - a_d) * self._prev_dx
        edy = a_d * dy + (1.0 - a_d) * self._prev_dy
        self._prev_dx = edx
        self._prev_dy = edy

        speed = math.hypot(edx, edy)
        cutoff = self.min_cutoff + self.beta * speed
        a = self._alpha(cutoff, dt)

        fx = a * x + (1.0 - a) * self._prev_x
        fy = a * y + (1.0 - a) * self._prev_y
        self._prev_x = fx
        self._prev_y = fy
        return fx, fy


class ZuptBiasTracker:
    """
    Zero-Velocity Update (ZUPT) slow-drift bias tracker.
    When the stick rests near center (r < max_radius) with low frame-to-frame motion
    for > settle_sec, gently tracks slow thermal/potentiometer creep without fighting
    intentional aiming.
    """

    def __init__(
        self,
        alpha: float = 0.002,
        max_radius: float = 0.15,
        vel_threshold: float = 0.008,
        settle_sec: float = 0.4,
    ) -> None:
        self.alpha = alpha
        self.max_radius = max_radius
        self.vel_threshold = vel_threshold
        self.settle_sec = settle_sec
        self.bias_x = 0.0
        self.bias_y = 0.0
        self._prev_x = 0.0
        self._prev_y = 0.0
        self._still_since: float | None = None

    def update(self, x: float, y: float, timestamp_sec: float) -> tuple[float, float]:
        r = math.hypot(x, y)
        vel = math.hypot(x - self._prev_x, y - self._prev_y)
        self._prev_x = x
        self._prev_y = y

        if r < self.max_radius and vel < self.vel_threshold:
            if self._still_since is None:
                self._still_since = timestamp_sec
            elif timestamp_sec - self._still_since >= self.settle_sec:
                self.bias_x = (1.0 - self.alpha) * self.bias_x + self.alpha * x
                self.bias_y = (1.0 - self.alpha) * self.bias_y + self.alpha * y
        else:
            self._still_since = None

        return x - self.bias_x, y - self.bias_y
