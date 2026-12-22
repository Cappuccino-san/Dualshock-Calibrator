import { describe, expect, it } from 'vitest';
import {
  CALIB_ACTION,
  CALIB_DEVICE,
  STICK_CALIB_TARGET,
  buildCalibCommand,
  denormalizeAxis,
  normalizeAxis,
  parseCalibFlags10,
  parseInputReport01,
} from '../src/index.js';

describe('ds4Protocol', () => {
  it('normalizes and denormalizes 8-bit ADC values accurately', () => {
    expect(normalizeAxis(0)).toBeCloseTo(-1.0, 5);
    expect(normalizeAxis(255)).toBeCloseTo(1.0, 5);
    expect(normalizeAxis(128)).toBeCloseTo(0.00392, 4);
    expect(denormalizeAxis(0)).toBe(128);
    expect(denormalizeAxis(-1)).toBe(0);
    expect(denormalizeAxis(1)).toBe(255);
  });

  it('parses USB Input Report 0x01 stick axes, triggers, and battery', () => {
    const bytes = new Uint8Array(63);
    bytes[0] = 200; // LX
    bytes[1] = 50;  // LY
    bytes[2] = 128; // RX
    bytes[3] = 127; // RY
    bytes[7] = 120; // L2
    bytes[8] = 255; // R2
    bytes[29] = 0x10 | 0x0b; // USB charging, 11/11 = 100%

    const frame = parseInputReport01(new DataView(bytes.buffer), 1000, false);
    expect(frame.raw).toEqual({ lx: 200, ly: 50, rx: 128, ry: 127 });
    expect(frame.l2).toBe(120);
    expect(frame.r2).toBe(255);
    expect(frame.usbCharging).toBe(true);
    expect(frame.batteryPct).toBe(100);
  });

  it('builds SET 0x90 calibration command packets', () => {
    const startCenter = buildCalibCommand(
      CALIB_ACTION.START,
      CALIB_DEVICE.ANALOG_STICK,
      STICK_CALIB_TARGET.CENTER
    );
    expect(Array.from(startCenter)).toEqual([1, 1, 1, 0, 0]);

    const measureCenter = buildCalibCommand(
      CALIB_ACTION.MEASURE,
      CALIB_DEVICE.ANALOG_STICK,
      STICK_CALIB_TARGET.CENTER
    );
    expect(Array.from(measureCenter)).toEqual([3, 1, 1, 0, 0]);
  });

  it('parses GET 0x10 calibration flag bitmasks', () => {
    const buf = new Uint8Array([0x03, 0x00, 0x0a, 0x00]); // gyro+accel ok; center+R2 ok
    const flags = parseCalibFlags10(new DataView(buf.buffer), false);
    expect(flags.isGyroCalibOk).toBe(true);
    expect(flags.isAccelCalibOk).toBe(true);
    expect(flags.isStickMinMaxCalibOk).toBe(false);
    expect(flags.isStickCenterCalibOk).toBe(true);
    expect(flags.isL2CalibOk).toBe(false);
    expect(flags.isR2CalibOk).toBe(true);
  });
});
