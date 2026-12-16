import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrushStroke,
  composeCutout,
  getNextStrategy,
  refineAlphaMatte,
} from './cutoutEngine';
import {
  buildPngDownloadName,
  formatPixelDimensions,
  validateImageFile,
} from './fileValidation';

function makeNeuralMatte(width: number, height: number): Uint8ClampedArray {
  const mask = new Uint8ClampedArray(width * height);
  const cx = width / 2;
  const cy = height / 2;
  const solidR = Math.min(width, height) * 0.28;
  const haloR = solidR + 3;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const idx = y * width + x;
      if (dist <= solidR) {
        mask[idx] = 255;
      } else if (dist <= haloR) {
        const t = 1 - (dist - solidR) / (haloR - solidR);
        mask[idx] = Math.round(t * 200);
      } else {
        mask[idx] = 0;
      }
    }
  }
  return mask;
}

test('refineAlphaMatte preserves solid foreground interior at all sensitivity settings', () => {
  const w = 64;
  const h = 64;
  const raw = makeNeuralMatte(w, h);
  const centerIdx = 32 * w + 32;

  const neutral = refineAlphaMatte(raw, w, h, { sensitivity: 50, feather: 1, trimEdge: 0 });
  const tight = refineAlphaMatte(raw, w, h, { sensitivity: 85, feather: 1, trimEdge: -1 });
  const soft = refineAlphaMatte(raw, w, h, { sensitivity: 20, feather: 3, trimEdge: 1 });

  // Solid subject interior must NEVER lose opacity regardless of sensitivity or trim
  assert.equal(neutral[centerIdx], 255);
  assert.equal(tight[centerIdx], 255);
  assert.equal(soft[centerIdx], 255);

  // Background corner must stay completely transparent
  assert.equal(neutral[0], 0);
  assert.equal(tight[0], 0);
  assert.equal(soft[0], 0);
});

test('refineAlphaMatte tight trim reduces boundary alpha more than soft recovery', () => {
  const w = 64;
  const h = 64;
  const raw = makeNeuralMatte(w, h);

  const tight = refineAlphaMatte(raw, w, h, { sensitivity: 72, feather: 0, trimEdge: -1 });
  const soft = refineAlphaMatte(raw, w, h, { sensitivity: 28, feather: 0, trimEdge: 1 });

  const sumAlpha = (arr: Uint8ClampedArray) => arr.reduce((acc, v) => acc + v, 0);
  assert.ok(sumAlpha(tight) < sumAlpha(raw));
  assert.ok(sumAlpha(soft) > sumAlpha(raw));
});

test('retry strategy cycles through all 4 AI cutout passes cleanly', () => {
  const s1 = getNextStrategy('ai_fast');
  const s2 = getNextStrategy(s1.id);
  const s3 = getNextStrategy(s2.id);
  const s4 = getNextStrategy(s3.id);

  assert.equal(s1.id, 'ai_hd');
  assert.equal(s2.id, 'ai_tight');
  assert.equal(s3.id, 'ai_soft');
  assert.equal(s4.id, 'ai_fast');
});

test('manual erase and restore brush strokes update alpha mask accurately', () => {
  const w = 40;
  const h = 40;
  const source = new Uint8ClampedArray(w * h * 4).fill(200);
  const mask = new Uint8ClampedArray(w * h).fill(255);

  applyBrushStroke(mask, w, h, {
    x0: 20,
    y0: 20,
    x1: 20,
    y1: 20,
    radius: 6,
    softness: 'hard',
    mode: 'erase',
  });

  const erased = composeCutout(source, mask, w, h);
  assert.equal(erased.rgba[(20 * w + 20) * 4 + 3], 0);
  assert.equal(erased.rgba[0 * 4 + 3], 255);
  assert.ok(erased.transparentRatio > 0.04);

  applyBrushStroke(mask, w, h, {
    x0: 20,
    y0: 20,
    x1: 20,
    y1: 20,
    radius: 8,
    softness: 'hard',
    mode: 'restore',
  });

  const restored = composeCutout(source, mask, w, h);
  assert.equal(restored.rgba[(20 * w + 20) * 4 + 3], 255);
  assert.equal(restored.transparentRatio, 0);
});

test('file validation and download filename builders behave deterministically', () => {
  assert.equal(
    validateImageFile({ name: 'photo.jpg', type: 'image/jpeg', size: 120_000 }).valid,
    true
  );
  assert.equal(
    validateImageFile({ name: 'notes.pdf', type: 'application/pdf', size: 120_000 }).valid,
    false
  );
  assert.equal(
    validateImageFile({ name: 'huge.png', type: 'image/png', size: 20 * 1024 * 1024 }).valid,
    false
  );

  assert.equal(buildPngDownloadName('Studio Vase 01.JPG', 1), 'ziscor-studio-vase-01.png');
  assert.equal(buildPngDownloadName('Studio Vase 01.JPG', 2), 'ziscor-studio-vase-01-2x.png');
  assert.equal(buildPngDownloadName('portrait.webp', 4), 'ziscor-portrait-4x.png');
  assert.equal(formatPixelDimensions(1600, 1200), '1,600 × 1,200 px');
});
