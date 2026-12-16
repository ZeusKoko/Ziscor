import test from 'node:test';
import assert from 'node:assert/strict';
import { computeUpscaledDimensions, upscaleRgba } from './upscaler';

test('upscaleRgba doubles and quadruples dimensions while preserving full transparency', () => {
  const w = 16;
  const h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Fill center 8x6 block with warm umber, outer frame completely transparent
  for (let y = 3; y < 9; y++) {
    for (let x = 4; x < 12; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 146;
      rgba[idx + 1] = 116;
      rgba[idx + 2] = 91;
      rgba[idx + 3] = 255;
    }
  }

  const up2 = upscaleRgba(rgba, w, h, 2, 0.55);
  assert.equal(up2.width, 32);
  assert.equal(up2.height, 24);
  assert.equal(up2.rgba.length, 32 * 24 * 4);
  // Corner stays fully transparent without dark fringe
  assert.equal(up2.rgba[3], 0);
  // Center remains opaque with accurate color
  const mid2 = (12 * 32 + 16) * 4;
  assert.equal(up2.rgba[mid2 + 3], 255);
  assert.ok(Math.abs(up2.rgba[mid2] - 146) <= 4);

  const up4 = upscaleRgba(rgba, w, h, 4, 0.55);
  assert.equal(up4.width, 64);
  assert.equal(up4.height, 48);
  assert.equal(up4.rgba[3], 0);
  const mid4 = (24 * 64 + 32) * 4;
  assert.equal(up4.rgba[mid4 + 3], 255);
});

test('computeUpscaledDimensions caps output safely at 4096px max edge', () => {
  const capped = computeUpscaledDimensions(2000, 1000, 4);
  assert.equal(capped.width, 4096);
  assert.equal(capped.height, 2048);
  assert.ok(capped.effectiveScale < 4);
});
