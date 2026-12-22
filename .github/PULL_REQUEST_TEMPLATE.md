## Summary

<!-- Briefly describe what this PR changes and why. -->

## Changes

- 

## Verification & Tests

- [ ] `npm run typecheck` passes
- [ ] `npm run test` passes (Vitest core suite)
- [ ] `npm run build` succeeds cleanly
- [ ] `python -m unittest discover -s apps/companion/tests -v` passes
- [ ] Tested on real DualShock 4 hardware or Mock Simulator (if UI/HID changed)

## Checklist

- [ ] Commits follow Conventional Commits (`feat(scope): ...`, `fix(scope): ...`)
- [ ] No secrets, `.env` files, or personal diagnostic dumps committed
- [ ] Hardware NVS safety gates (genuine verification + volatile-first + auto re-lock) remain intact
