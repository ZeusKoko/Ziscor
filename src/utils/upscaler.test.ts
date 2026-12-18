import test from 'node:test';
import assert from 'node:assert/strict';
import { computeUpscaledDimensions, upscaleRgba } from './upscaler';
import { buildUpscaledDownloadName } from './fileValidation';
import {
  computeServerUpscaleDims,
  formatFileSize,
  parseUpscaleParams,
} from './upscalePresets';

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

test('buildUpscaledDownloadName formats PNG, JPG, and WebP filenames cleanly', () => {
  assert.equal(buildUpscaledDownloadName('My Photo 01.PNG', 2, 'png'), 'ziscor-my-photo-01-2x.png');
  assert.equal(buildUpscaledDownloadName('product shot.webp', 4, 'jpeg'), 'ziscor-product-shot-4x.jpg');
  assert.equal(buildUpscaledDownloadName('banner.jpg', 2, 'webp'), 'ziscor-banner-2x.webp');
});

test('parseUpscaleParams, computeServerUpscaleDims, and formatFileSize handle edge cases safely', () => {
  const defaults = parseUpscaleParams({});
  assert.deepEqual(defaults, {
    scale: 2,
    preset: 'photo',
    sharpen: 65,
    clarity: 35,
    format: 'png',
  });

  const clamped = parseUpscaleParams({
    scale: '4',
    preset: 'denoise',
    sharpen: '150',
    clarity: '-10',
    format: 'jpg',
  });
  assert.deepEqual(clamped, {
    scale: 4,
    preset: 'denoise',
    sharpen: 100,
    clarity: 0,
    format: 'jpeg',
  });

  assert.deepEqual(computeServerUpscaleDims(800, 600, 2), { width: 1600, height: 1200 });
  assert.deepEqual(computeServerUpscaleDims(2000, 1000, 4), { width: 4096, height: 2048 });
  assert.equal(formatFileSize(512_000), '500 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.00 MB');
});
