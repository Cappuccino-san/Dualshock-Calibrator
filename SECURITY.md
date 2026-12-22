# Security & Hardware Safety Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.x`   | Yes       |

## Hardware Calibration Safety Guarantees

Because DualShock 4 calibration writes to controller Non-Volatile Storage (NVS) flash, this project enforces strict hardware safety invariants:

1. **Genuine Hardware Gate**: Hardware calibration (`SET 0x90` / `SET 0xA0`) is blocked unless the connected controller passes Sony VID (`0x054C`), PID (`0x05C4` / `0x09CC`), and firmware info (`GET 0xA3`) verification.
2. **Volatile-RAM First**: All center and range calibrations execute in temporary volatile RAM first (fully reversible by unplugging USB).
3. **Automatic Flash Re-Lock**: Permanent NVS commits unlock flash-mirror only after explicit user confirmation and immediately re-lock (`SET 0xA0` lock) upon completion or error.
4. **Local-Only Telemetry**: All WebHID telemetry, AI drift classification, and profile exports run 100% locally in your browser or Python companion—zero telemetry is transmitted to external servers.

## Reporting a Vulnerability

If you discover a security issue or hardware-safety bug, please open a private security advisory via GitHub Security Advisories on this repository rather than filing a public issue. Include reproduction steps, controller model/PID, and OS/browser versions.
