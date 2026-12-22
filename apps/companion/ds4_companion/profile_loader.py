"""
Loads exported DualShock AI Calibrator JSON diagnostic snapshots (schemaVersion 1.0.0)
into live DeadzoneConfig objects for Left and Right sticks.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .filters import DeadzoneConfig, DeadzoneShape


@dataclass(frozen=True)
class CompanionProfile:
    source_name: str
    preset: str
    left: DeadzoneConfig
    right: DeadzoneConfig


def default_profile(shape: DeadzoneShape = "elliptical") -> CompanionProfile:
    return CompanionProfile(
        source_name="Default Balanced Profile",
        preset="balanced",
        left=DeadzoneConfig(shape=shape, radial=0.05, elliptical_x=0.05, elliptical_y=0.05),
        right=DeadzoneConfig(shape=shape, radial=0.05, elliptical_x=0.05, elliptical_y=0.05),
    )


def load_snapshot_profile(
    json_path: str | Path, shape: DeadzoneShape = "elliptical"
) -> CompanionProfile:
    path = Path(json_path)
    data = json.loads(path.read_text(encoding="utf-8"))

    schema = data.get("schemaVersion")
    if schema != "1.0.0":
        raise ValueError(f"Unsupported diagnostic snapshot schemaVersion: {schema!r}")

    sticks = data.get("sticks", {})
    left_dz = sticks["left"]["deadzone"]
    right_dz = sticks["right"]["deadzone"]

    return CompanionProfile(
        source_name=path.name,
        preset=str(data.get("preset", "balanced")),
        left=DeadzoneConfig(
            shape=shape,
            radial=float(left_dz["radial"]),
            elliptical_x=float(left_dz["ellipticalX"]),
            elliptical_y=float(left_dz["ellipticalY"]),
            curve_gamma=float(left_dz.get("curveGamma", 1.0)),
        ),
        right=DeadzoneConfig(
            shape=shape,
            radial=float(right_dz["radial"]),
            elliptical_x=float(right_dz["ellipticalX"]),
            elliptical_y=float(right_dz["ellipticalY"]),
            curve_gamma=float(right_dz.get("curveGamma", 1.0)),
        ),
    )
