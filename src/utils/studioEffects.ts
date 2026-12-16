export type FramePreset = 'original' | 'trim' | '1:1' | '4:5';
export type ShadowPreset = 'none' | 'soft' | 'float' | 'contact';

export interface FrameOptions {
  preset: FramePreset;
  /** Margin around the subject as a percentage (0..24) for trim/aspect presets */
  paddingPercent: number;
}

export interface StyleOptions {
  /** Die-cut sticker border thickness in base pixels (0 = off) */
  outlineWidth: number;
  /** Hex color for the sticker outline */
  outlineColor: string;
  /** Studio drop/contact shadow style */
  shadow: ShadowPreset;
}

export interface AlphaBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  empty: boolean;
}

export interface FrameLayout {
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  /** Source rectangle origin copied into output */
  srcX: number;
  srcY: number;
  srcWidth: number;
  srcHeight: number;
  /** Destination offset inside output buffer where (srcX, srcY) lands */
  destX: number;
  destY: number;
}

export interface StyledCutoutResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  transparentRatio: number;
}

export interface OutlineSwatch {
  id: string;
  label: string;
  hex: string;
}

export const OUTLINE_SWATCHES: OutlineSwatch[] = [
  { id: 'white', label: 'Sticker white', hex: '#FFFFFF' },
  { id: 'cream', label: 'Warm cream', hex: '#FBEBDA' },
  { id: 'blush', label: 'Studio blush', hex: '#F8BED7' },
  { id: 'mauve', label: 'Dusty mauve', hex: '#C092AD' },
  { id: 'ink', label: 'Deep ink', hex: '#2B211A' },
];

export const DEFAULT_FRAME_OPTIONS: FrameOptions = {
  preset: 'original',
  paddingPercent: 8,
};

export const DEFAULT_STYLE_OPTIONS: StyleOptions = {
  outlineWidth: 0,
  outlineColor: '#FFFFFF',
  shadow: 'none',
};

export function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [255, 255, 255];
}

/**
 * Finds the tight bounding box around all visible pixels (alpha >= alphaThreshold).
 */
export function findAlphaBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 32
): AlphaBounds {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const checkNeighbors = width >= 12 && height >= 12;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const a = rgba[(rowOff + x) * 4 + 3];
      if (a >= alphaThreshold) {
        if (checkNeighbors && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          let solidNeighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const nRow = (y + dy) * width;
            for (let dx = -1; dx <= 1; dx++) {
              if (rgba[(nRow + x + dx) * 4 + 3] >= alphaThreshold) solidNeighbors++;
            }
          }
          if (solidNeighbors < 4) continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      minX: 0,
      minY: 0,
      maxX: Math.max(0, width - 1),
      maxY: Math.max(0, height - 1),
      width,
      height,
      empty: true,
    };
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    empty: false,
  };
}

/**
 * Calculates extra pixel margin needed so outline and drop shadow are never clipped
 * when auto-crop or aspect presets are active.
 */
export function computeEffectHeadroom(
  subjectMaxDim: number,
  style: StyleOptions
): { top: number; right: number; bottom: number; left: number } {
  const outlinePad = style.outlineWidth > 0 ? Math.ceil(style.outlineWidth) + 2 : 0;

  let sTop = 0;
  let sRight = 0;
  let sBottom = 0;
  let sLeft = 0;

  if (style.shadow === 'soft') {
    const blur = Math.max(6, Math.round(subjectMaxDim * 0.02));
    const offsetY = Math.max(4, Math.round(subjectMaxDim * 0.013));
    const spread = Math.round(blur * 1.4);
    sTop = Math.max(0, spread - offsetY);
    sRight = spread;
    sBottom = spread + offsetY;
    sLeft = spread;
  } else if (style.shadow === 'float') {
    const blur = Math.max(10, Math.round(subjectMaxDim * 0.032));
    const offsetX = Math.max(3, Math.round(subjectMaxDim * 0.008));
    const offsetY = Math.max(8, Math.round(subjectMaxDim * 0.026));
    const spread = Math.round(blur * 1.4);
    sTop = Math.max(0, spread - offsetY);
    sRight = spread + offsetX;
    sBottom = spread + offsetY;
    sLeft = Math.max(0, spread - offsetX);
  } else if (style.shadow === 'contact') {
    const padX = Math.max(10, Math.round(subjectMaxDim * 0.03));
    const padBottom = Math.max(14, Math.round(subjectMaxDim * 0.055));
    sRight = padX;
    sLeft = padX;
    sBottom = padBottom;
  }

  return {
    top: Math.max(outlinePad, sTop),
    right: Math.max(outlinePad, sRight),
    bottom: Math.max(outlinePad, sBottom),
    left: Math.max(outlinePad, sLeft),
  };
}

/**
 * Computes the exact framing geometry for Original, Auto-Crop Trim, 1:1 Square, and 4:5 Portrait.
 * Never scales or distorts source pixels; only crops/pads symmetrically around the subject.
 */
export function computeFrameLayout(
  rgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  frame: FrameOptions,
  style: StyleOptions
): FrameLayout {
  if (frame.preset === 'original') {
    return {
      sourceWidth,
      sourceHeight,
      outputWidth: sourceWidth,
      outputHeight: sourceHeight,
      srcX: 0,
      srcY: 0,
      srcWidth: sourceWidth,
      srcHeight: sourceHeight,
      destX: 0,
      destY: 0,
    };
  }

  const bounds = findAlphaBounds(rgba, sourceWidth, sourceHeight);
  const subjectMaxDim = Math.max(bounds.width, bounds.height, 1);
  const headroom = computeEffectHeadroom(subjectMaxDim, style);
  const padRatio = Math.max(0, Math.min(24, frame.paddingPercent)) / 100;
  const userPad = Math.round(subjectMaxDim * padRatio);

  const reqLeft = userPad + headroom.left;
  const reqRight = userPad + headroom.right;
  const reqTop = userPad + headroom.top;
  const reqBottom = userPad + headroom.bottom;

  let outputWidth = bounds.width + reqLeft + reqRight;
  let outputHeight = bounds.height + reqTop + reqBottom;

  if (frame.preset === '1:1') {
    const side = Math.max(outputWidth, outputHeight);
    outputWidth = side;
    outputHeight = side;
  } else if (frame.preset === '4:5') {
    const targetRatio = 4 / 5; // width / height = 0.8
    if (outputWidth / outputHeight > targetRatio) {
      outputHeight = Math.ceil(outputWidth / targetRatio);
    } else {
      outputWidth = Math.ceil(outputHeight * targetRatio);
    }
  }

  outputWidth = Math.max(1, outputWidth);
  outputHeight = Math.max(1, outputHeight);

  // Center the subject (including any asymmetric shadow headroom) cleanly inside output
  const contentW = bounds.width + headroom.left + headroom.right;
  const contentH = bounds.height + headroom.top + headroom.bottom;
  const extraX = Math.max(0, outputWidth - contentW);
  const extraY = Math.max(0, outputHeight - contentH);

  const destX = Math.floor(extraX / 2) + headroom.left;
  const destY = Math.floor(extraY / 2) + headroom.top;

  return {
    sourceWidth,
    sourceHeight,
    outputWidth,
    outputHeight,
    srcX: bounds.minX,
    srcY: bounds.minY,
    srcWidth: bounds.width,
    srcHeight: bounds.height,
    destX,
    destY,
  };
}

/**
 * Maps a point in the framed output canvas back to the original working mask coordinates
 * so manual Erase/Restore brushes stay pixel-accurate in Trim, 1:1, and 4:5 modes.
 */
export function mapOutputToSource(
  outX: number,
  outY: number,
  layout: FrameLayout
): { x: number; y: number } {
  return {
    x: outX - layout.destX + layout.srcX,
    y: outY - layout.destY + layout.srcY,
  };
}

/**
 * Copies the source RGBA region defined by `layout` into a transparent output RGBA buffer.
 */
export function renderFramedRgba(
  sourceRgba: Uint8ClampedArray,
  layout: FrameLayout
): Uint8ClampedArray {
  if (
    layout.outputWidth === layout.sourceWidth &&
    layout.outputHeight === layout.sourceHeight &&
    layout.srcX === 0 &&
    layout.srcY === 0 &&
    layout.destX === 0 &&
    layout.destY === 0
  ) {
    return new Uint8ClampedArray(sourceRgba);
  }

  const out = new Uint8ClampedArray(layout.outputWidth * layout.outputHeight * 4);
  const copyW = Math.min(layout.srcWidth, layout.outputWidth - layout.destX, layout.sourceWidth - layout.srcX);
  const copyH = Math.min(layout.srcHeight, layout.outputHeight - layout.destY, layout.sourceHeight - layout.srcY);

  for (let y = 0; y < copyH; y++) {
    const sy = layout.srcY + y;
    const dy = layout.destY + y;
    if (sy < 0 || dy < 0 || sy >= layout.sourceHeight || dy >= layout.outputHeight) continue;

    const srcRowStart = (sy * layout.sourceWidth + layout.srcX) * 4;
    const dstRowStart = (dy * layout.outputWidth + layout.destX) * 4;
    out.set(sourceRgba.subarray(srcRowStart, srcRowStart + copyW * 4), dstRowStart);
  }

  return out;
}

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher, O(N) exact).
 */
function distanceTransform1D(
  f: Float32Array,
  n: number,
  v: Int32Array,
  z: Float32Array,
  out: Float32Array
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;

  for (let q = 1; q < n; q++) {
    const fq = f[q];
    let s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) {
      k++;
    }
    const diff = q - v[k];
    out[q] = diff * diff + f[v[k]];
  }
}

/**
 * Computes exact 2D Euclidean distance to the nearest foreground pixel (alpha >= 128)
 * in linear O(W * H) time for smooth, circular, anti-aliased sticker borders.
 */
function computeAlphaDistanceField(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Float32Array {
  const INF = 1e12;
  const total = width * height;
  const grid = new Float32Array(total);
  grid.fill(INF);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const i = rowOff + x;
      if (rgba[i * 4 + 3] >= 150) {
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          let count = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const nRow = (y + dy) * width;
            for (let dx = -1; dx <= 1; dx++) {
              if (rgba[(nRow + x + dx) * 4 + 3] >= 120) count++;
            }
          }
          if (count < 4) continue;
        }
        grid[i] = 0;
      }
    }
  }

  const maxSide = Math.max(width, height);
  const f = new Float32Array(maxSide);
  const d = new Float32Array(maxSide);
  const v = new Int32Array(maxSide);
  const z = new Float32Array(maxSide + 1);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = grid[rowOff + x];
    }
    distanceTransform1D(f, width, v, z, d);
    for (let x = 0; x < width; x++) {
      grid[rowOff + x] = d[x];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = grid[y * width + x];
    }
    distanceTransform1D(f, height, v, z, d);
    for (let y = 0; y < height; y++) {
      grid[y * width + x] = Math.sqrt(d[y]);
    }
  }

  return grid;
}

/**
 * Fast O(W * H) separable box blur (3 passes approximate a true Gaussian blur cleanly).
 */
function blurAlphaChannel(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const r = Math.max(1, Math.round(radius));
  let current = new Float32Array(src);
  let next = new Float32Array(width * height);

  const passes = 3;
  const windowSize = r * 2 + 1;

  for (let pass = 0; pass < passes; pass++) {
    // Horizontal sliding sum
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let sum = current[rowOff] * (r + 1);
      for (let k = 1; k <= r; k++) {
        sum += current[rowOff + Math.min(width - 1, k)];
      }
      for (let x = 0; x < width; x++) {
        next[rowOff + x] = sum / windowSize;
        const addIdx = Math.min(width - 1, x + r + 1);
        const subIdx = Math.max(0, x - r);
        sum += current[rowOff + addIdx] - current[rowOff + subIdx];
      }
    }

    // Vertical sliding sum
    for (let x = 0; x < width; x++) {
      let sum = next[x] * (r + 1);
      for (let k = 1; k <= r; k++) {
        sum += next[Math.min(height - 1, k) * width + x];
      }
      for (let y = 0; y < height; y++) {
        current[y * width + x] = sum / windowSize;
        const addY = Math.min(height - 1, y + r + 1);
        const subY = Math.max(0, y - r);
        sum += next[addY * width + x] - next[subY * width + x];
      }
    }
  }

  return current;
}

/**
 * Generates a smooth alpha layer for Soft, Float, or grounded Contact studio shadows.
 */
function buildShadowAlphaLayer(
  silhouetteAlpha: Uint8ClampedArray,
  width: number,
  height: number,
  shadow: ShadowPreset,
  scaleFactor: number
): Float32Array | null {
  if (shadow === 'none') return null;

  const total = width * height;
  const baseMaxDim = Math.max(width, height) / Math.max(1, scaleFactor);

  if (shadow === 'contact') {
    // Find subject silhouette bounds to anchor a natural floor shadow beneath the base
    let minX = width;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        if (silhouetteAlpha[rowOff + x] >= 40) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < 0) return null;

    const subjectW = maxX - minX + 1;
    const cx = (minX + maxX) / 2;
    const cy = Math.min(height - 2, maxY + Math.round(baseMaxDim * 0.012 * scaleFactor));
    const rx = Math.max(12 * scaleFactor, subjectW * 0.44);
    const ry = Math.max(5 * scaleFactor, baseMaxDim * 0.032 * scaleFactor);

    const layer = new Float32Array(total);
    const yStart = Math.max(0, Math.floor(cy - ry * 1.4));
    const yEnd = Math.min(height - 1, Math.ceil(cy + ry * 1.4));
    const xStart = Math.max(0, Math.floor(cx - rx * 1.4));
    const xEnd = Math.min(width - 1, Math.ceil(cx + rx * 1.4));

    for (let y = yStart; y <= yEnd; y++) {
      const dy = (y - cy) / ry;
      const rowOff = y * width;
      for (let x = xStart; x <= xEnd; x++) {
        const dx = (x - cx) / rx;
        const distSq = dx * dx + dy * dy;
        if (distSq < 1.8) {
          // Gaussian-like falloff: denser in the core, whisper-soft outward
          const core = Math.exp(-distSq * 2.4);
          layer[rowOff + x] = Math.min(1, core * 0.48);
        }
      }
    }
    return layer;
  }

  // Drop shadow ('soft' or 'float') from shifted silhouette + separable Gaussian blur
  const isFloat = shadow === 'float';
  const offsetX = Math.round((isFloat ? baseMaxDim * 0.008 : 0) * scaleFactor);
  const offsetY = Math.round((isFloat ? baseMaxDim * 0.026 : baseMaxDim * 0.013) * scaleFactor);
  const blurRadius = Math.max(
    4,
    Math.round((isFloat ? baseMaxDim * 0.022 : baseMaxDim * 0.014) * scaleFactor)
  );
  const opacity = isFloat ? 0.34 : 0.28;

  const shifted = new Float32Array(total);
  for (let y = 0; y < height; y++) {
    const sy = y - offsetY;
    if (sy < 0 || sy >= height) continue;
    const dstRow = y * width;
    const srcRow = sy * width;
    for (let x = 0; x < width; x++) {
      const sx = x - offsetX;
      if (sx < 0 || sx >= width) continue;
      shifted[dstRow + x] = silhouetteAlpha[srcRow + sx] / 255;
    }
  }

  const blurred = blurAlphaChannel(shifted, width, height, blurRadius);
  for (let i = 0; i < total; i++) {
    blurred[i] = Math.min(1, blurred[i] * opacity);
  }
  return blurred;
}

/**
 * Applies optional die-cut sticker outline and studio shadow behind a transparent RGBA cutout.
 * Preserves straight-alpha transparency and crisp subject edges.
 */
export function applyStickerAndShadow(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  style: StyleOptions,
  scaleFactor = 1
): StyledCutoutResult {
  const total = width * height;
  const effectiveOutline = Math.max(0, style.outlineWidth * scaleFactor);
  const hasOutline = effectiveOutline > 0.25;
  const hasShadow = style.shadow !== 'none';

  if (!hasOutline && !hasShadow) {
    let transparent = 0;
    for (let i = 0; i < total; i++) {
      if (rgba[i * 4 + 3] < 16) transparent++;
    }
    return {
      rgba: new Uint8ClampedArray(rgba),
      width,
      height,
      transparentRatio: total > 0 ? transparent / total : 0,
    };
  }

  // Step 1: Compute outline alpha layer using exact 2D Euclidean Distance Transform
  let outlineAlpha: Float32Array | null = null;
  if (hasOutline) {
    const dist = computeAlphaDistanceField(rgba, width, height);
    outlineAlpha = new Float32Array(total);
    const aaBand = Math.max(1.2, 1.4 * scaleFactor);
    const innerEdge = effectiveOutline - aaBand * 0.5;
    const outerEdge = effectiveOutline + aaBand * 0.5;

    for (let i = 0; i < total; i++) {
      const d = dist[i];
      if (d <= innerEdge) {
        outlineAlpha[i] = 1;
      } else if (d < outerEdge) {
        outlineAlpha[i] = Math.max(0, Math.min(1, (outerEdge - d) / aaBand));
      } else {
        outlineAlpha[i] = 0;
      }
    }
  }

  // Step 2: Compute shadow alpha layer from combined (subject + outline) silhouette
  let shadowAlpha: Float32Array | null = null;
  if (hasShadow) {
    const silhouette = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i++) {
      const subA = rgba[i * 4 + 3];
      const outA = outlineAlpha ? Math.round(outlineAlpha[i] * 255) : 0;
      silhouette[i] = subA > outA ? subA : outA;
    }
    shadowAlpha = buildShadowAlphaLayer(silhouette, width, height, style.shadow, scaleFactor);
  }

  // Step 3: Porter-Duff Source-Over compositing: Shadow -> Outline -> Subject
  const [outR, outG, outB] = parseHexColor(style.outlineColor);
  // Warm espresso shadow tint matching ziscor palette (#2B211A)
  const shR = 43;
  const shG = 33;
  const shB = 26;

  const result = new Uint8ClampedArray(total * 4);
  let transparentCount = 0;

  for (let i = 0; i < total; i++) {
    const idx = i * 4;

    // Layer 1: Shadow (premultiplied accumulator)
    let accA = shadowAlpha ? shadowAlpha[i] : 0;
    let accR = shR * accA;
    let accG = shG * accA;
    let accB = shB * accA;

    // Layer 2: Sticker Outline over Shadow
    if (outlineAlpha) {
      const oa = outlineAlpha[i];
      if (oa > 0) {
        const inv = 1 - oa;
        accR = outR * oa + accR * inv;
        accG = outG * oa + accG * inv;
        accB = outB * oa + accB * inv;
        accA = oa + accA * inv;
      }
    }

    // Layer 3: Original Subject over (Outline + Shadow)
    const sa = rgba[idx + 3] / 255;
    if (sa > 0) {
      const inv = 1 - sa;
      accR = rgba[idx] * sa + accR * inv;
      accG = rgba[idx + 1] * sa + accG * inv;
      accB = rgba[idx + 2] * sa + accB * inv;
      accA = sa + accA * inv;
    }

    if (accA > 0.001) {
      result[idx] = Math.min(255, Math.max(0, Math.round(accR / accA)));
      result[idx + 1] = Math.min(255, Math.max(0, Math.round(accG / accA)));
      result[idx + 2] = Math.min(255, Math.max(0, Math.round(accB / accA)));
      const finalA = Math.min(255, Math.max(0, Math.round(accA * 255)));
      result[idx + 3] = finalA;
      if (finalA < 16) transparentCount++;
    } else {
      transparentCount++;
    }
  }

  return {
    rgba: result,
    width,
    height,
    transparentRatio: total > 0 ? transparentCount / total : 0,
  };
}
