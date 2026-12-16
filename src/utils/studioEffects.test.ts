import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStickerAndShadow,
  computeFrameLayout,
  DEFAULT_STYLE_OPTIONS,
  findAlphaBounds,
  mapOutputToSource,
  renderFramedRgba,
} from './studioEffects';

function makeSubjectImage(
  width: number,
  height: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  color: [number, number, number] = [200, 80, 120]
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = box.y0; y <= box.y1; y++) {
    for (let x = box.x0; x <= box.x1; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

test('findAlphaBounds detects tight subject bounding box and handles empty images', () => {
  const rgba = makeSubjectImage(100, 80, { x0: 25, y0: 15, x1: 64, y1: 54 });
  const bounds = findAlphaBounds(rgba, 100, 80);

  assert.equal(bounds.empty, false);
  assert.equal(bounds.minX, 25);
  assert.equal(bounds.minY, 15);
  assert.equal(bounds.maxX, 64);
  assert.equal(bounds.maxY, 54);
  assert.equal(bounds.width, 40);
  assert.equal(bounds.height, 40);

  const empty = new Uint8ClampedArray(20 * 20 * 4);
  const emptyBounds = findAlphaBounds(empty, 20, 20);
  assert.equal(emptyBounds.empty, true);
  assert.equal(emptyBounds.width, 20);
  assert.equal(emptyBounds.height, 20);
});

test('computeFrameLayout trims transparent margins and enforces 1:1 and 4:5 aspect ratios', () => {
  // Wide 120x80 image with a tall 20x40 subject in the center
  const rgba = makeSubjectImage(120, 80, { x0: 50, y0: 20, x1: 69, y1: 59 });

  const orig = computeFrameLayout(
    rgba,
    120,
    80,
    { preset: 'original', paddingPercent: 8 },
    DEFAULT_STYLE_OPTIONS
  );
  assert.equal(orig.outputWidth, 120);
  assert.equal(orig.outputHeight, 80);

  const trimmed = computeFrameLayout(
    rgba,
    120,
    80,
    { preset: 'trim', paddingPercent: 10 },
    DEFAULT_STYLE_OPTIONS
  );
  // Subject 20x40 + 4px padding on each side -> 28x48
  assert.equal(trimmed.outputWidth, 28);
  assert.equal(trimmed.outputHeight, 48);
  assert.ok(trimmed.outputWidth < 120 && trimmed.outputHeight < 80);

  const square = computeFrameLayout(
    rgba,
    120,
    80,
    { preset: '1:1', paddingPercent: 10 },
    DEFAULT_STYLE_OPTIONS
  );
  assert.equal(square.outputWidth, square.outputHeight);
  assert.equal(square.outputWidth, 48);

  const portrait = computeFrameLayout(
    rgba,
    120,
    80,
    { preset: '4:5', paddingPercent: 10 },
    DEFAULT_STYLE_OPTIONS
  );
  const ratio = portrait.outputWidth / portrait.outputHeight;
  assert.ok(Math.abs(ratio - 0.8) < 0.04, `Expected ~0.8 aspect ratio, got ${ratio}`);
});

test('mapOutputToSource maps framed output pixel coordinates back to exact source subject pixels', () => {
  const rgba = makeSubjectImage(120, 80, { x0: 50, y0: 20, x1: 69, y1: 59 });
  const layout = computeFrameLayout(
    rgba,
    120,
    80,
    { preset: '1:1', paddingPercent: 10 },
    DEFAULT_STYLE_OPTIONS
  );
  const framed = renderFramedRgba(rgba, layout);

  // Top-left pixel of subject inside framed image is at (layout.destX, layout.destY)
  const framedIdx = (layout.destY * layout.outputWidth + layout.destX) * 4;
  assert.equal(framed[framedIdx + 3], 255);

  const mapped = mapOutputToSource(layout.destX, layout.destY, layout);
  assert.equal(mapped.x, 50);
  assert.equal(mapped.y, 20);
});

test('applyStickerAndShadow adds smooth die-cut outline preserving subject core pixels', () => {
  const rgba = makeSubjectImage(80, 80, { x0: 30, y0: 30, x1: 49, y1: 49 }, [180, 40, 90]);
  const styled = applyStickerAndShadow(rgba, 80, 80, {
    outlineWidth: 6,
    outlineColor: '#FFFFFF',
    shadow: 'none',
  });

  // Interior subject pixel must remain original color
  const coreIdx = (40 * 80 + 40) * 4;
  assert.equal(styled.rgba[coreIdx], 180);
  assert.equal(styled.rgba[coreIdx + 1], 40);
  assert.equal(styled.rgba[coreIdx + 2], 90);
  assert.equal(styled.rgba[coreIdx + 3], 255);

  // Pixel 3px outside subject (x=27, y=40) must be opaque white sticker outline
  const borderIdx = (40 * 80 + 27) * 4;
  assert.equal(styled.rgba[borderIdx], 255);
  assert.equal(styled.rgba[borderIdx + 1], 255);
  assert.equal(styled.rgba[borderIdx + 2], 255);
  assert.equal(styled.rgba[borderIdx + 3], 255);

  // Far corner pixel (x=2, y=2) must remain fully transparent
  const cornerIdx = (2 * 80 + 2) * 4;
  assert.equal(styled.rgba[cornerIdx + 3], 0);
});

test('applyStickerAndShadow renders soft and contact shadows below subject with transparent corners', () => {
  const rgba = makeSubjectImage(120, 120, { x0: 40, y0: 30, x1: 79, y1: 69 }, [90, 120, 200]);

  const soft = applyStickerAndShadow(rgba, 120, 120, {
    outlineWidth: 0,
    outlineColor: '#FFFFFF',
    shadow: 'soft',
  });

  // Pixel slightly below bottom of subject (x=60, y=73) should have visible shadow alpha
  const belowIdx = (73 * 120 + 60) * 4;
  assert.ok(soft.rgba[belowIdx + 3] > 20, `Expected visible soft shadow below subject, got alpha ${soft.rgba[belowIdx + 3]}`);
  // Corner stays transparent
  assert.equal(soft.rgba[3], 0);

  const contact = applyStickerAndShadow(rgba, 120, 120, {
    outlineWidth: 0,
    outlineColor: '#FFFFFF',
    shadow: 'contact',
  });
  const floorIdx = (72 * 120 + 60) * 4;
  assert.ok(contact.rgba[floorIdx + 3] > 20, `Expected visible contact shadow under subject, got alpha ${contact.rgba[floorIdx + 3]}`);
  assert.equal(contact.rgba[3], 0);
});
