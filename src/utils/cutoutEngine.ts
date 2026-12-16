export type CutoutStrategyId = 'ai_fast' | 'ai_hd' | 'ai_tight' | 'ai_soft';
export type NeuralModelTier = 'small' | 'medium';

export interface CutoutStrategyMeta {
  id: CutoutStrategyId;
  label: string;
  shortHint: string;
  model: NeuralModelTier;
  defaultSensitivity: number;
  defaultFeather: number;
  trimEdge: -1 | 0 | 1;
}

export const CUTOUT_STRATEGIES: readonly CutoutStrategyMeta[] = [
  {
    id: 'ai_fast',
    label: 'AI Studio Cutout',
    shortHint: 'High-precision neural segmentation for portraits, products, and complex scenes',
    model: 'medium',
    defaultSensitivity: 50,
    defaultFeather: 1,
    trimEdge: 0,
  },
  {
    id: 'ai_hd',
    label: 'AI Alternate Cut',
    shortHint: 'Secondary neural pass for contrasting silhouettes and tough lighting',
    model: 'small',
    defaultSensitivity: 54,
    defaultFeather: 1,
    trimEdge: 0,
  },
  {
    id: 'ai_tight',
    label: 'AI Tight Edge',
    shortHint: 'Contracts outer matte to trim soft shadows and color fringe',
    model: 'medium',
    defaultSensitivity: 66,
    defaultFeather: 1,
    trimEdge: -1,
  },
  {
    id: 'ai_soft',
    label: 'AI Soft Recovery',
    shortHint: 'Expands delicate hair strands and soft semi-transparent edges',
    model: 'medium',
    defaultSensitivity: 34,
    defaultFeather: 3,
    trimEdge: 1,
  },
] as const;

export function getNextStrategy(current: CutoutStrategyId): CutoutStrategyMeta {
  const index = CUTOUT_STRATEGIES.findIndex((s) => s.id === current);
  const nextIndex = (index + 1) % CUTOUT_STRATEGIES.length;
  return CUTOUT_STRATEGIES[nextIndex];
}

export function getStrategyMeta(id: CutoutStrategyId): CutoutStrategyMeta {
  return CUTOUT_STRATEGIES.find((s) => s.id === id) ?? CUTOUT_STRATEGIES[0];
}

export interface MatteRefineOptions {
  /** 10 (recover softer edges) to 90 (tighter edge cutoff); 50 preserves raw neural matte */
  sensitivity: number;
  /** 0 (raw neural sharpness) to 8 (gentle edge feathering in px) */
  feather: number;
  /** -1 contracts boundary 1px, 0 neutral, +1 expands boundary 1px */
  trimEdge: -1 | 0 | 1;
}

export interface BrushStroke {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  radius: number;
  softness: 'hard' | 'soft';
  mode: 'erase' | 'restore';
}

/**
 * Separable box blur on a 1-channel alpha mask for smooth boundary feathering.
 */
function boxBlurMask(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number
): Uint8ClampedArray {
  if (radius <= 0) return new Uint8ClampedArray(mask);
  const r = Math.min(10, Math.max(1, Math.round(radius)));
  const temp = new Uint8ClampedArray(mask.length);
  const out = new Uint8ClampedArray(mask.length);
  const windowSize = r * 2 + 1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let dx = -r; dx <= r; dx++) {
      const cx = Math.max(0, Math.min(width - 1, dx));
      sum += mask[row + cx];
    }
    for (let x = 0; x < width; x++) {
      temp[row + x] = Math.round(sum / windowSize);
      const removeX = Math.max(0, Math.min(width - 1, x - r));
      const addX = Math.max(0, Math.min(width - 1, x + r + 1));
      sum += mask[row + addX] - mask[row + removeX];
    }
  }

  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let dy = -r; dy <= r; dy++) {
      const cy = Math.max(0, Math.min(height - 1, dy));
      sum += temp[cy * width + x];
    }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = Math.round(sum / windowSize);
      const removeY = Math.max(0, Math.min(height - 1, y - r));
      const addY = Math.max(0, Math.min(height - 1, y + r + 1));
      sum += temp[addY * width + x] - temp[removeY * width + x];
    }
  }

  return out;
}

/**
 * 1px morphological min (erode) or max (dilate) on a grayscale alpha matte.
 */
function morphMask1px(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  mode: 'erode' | 'dilate'
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(mask);
  const isErode = mode === 'erode';

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const c = mask[idx];
      const u = mask[idx - width];
      const d = mask[idx + width];
      const l = mask[idx - 1];
      const r = mask[idx + 1];

      out[idx] = isErode
        ? Math.min(c, u, d, l, r)
        : Math.max(c, u, d, l, r);
    }
  }
  return out;
}

/**
 * Refines a neural segmentation alpha matte (0..255) according to edge trim,
 * sensitivity cutoff, and feather smoothness. Strictly preserves solid interior
 * foreground pixels (alpha === 255) so subjects are never punched with holes.
 */
export function refineAlphaMatte(
  rawAiMask: Uint8ClampedArray,
  width: number,
  height: number,
  options: MatteRefineOptions
): Uint8ClampedArray {
  const total = width * height;
  let working: Uint8ClampedArray = new Uint8ClampedArray(rawAiMask);

  // Optional 1px morphological edge contraction or expansion
  if (options.trimEdge === -1) {
    working = morphMask1px(working, width, height, 'erode');
  } else if (options.trimEdge === 1) {
    working = morphMask1px(working, width, height, 'dilate');
  }

  // Sensitivity curve: 50 is neutral; >50 trims faint halo pixels; <50 lifts faint subject edges.
  // Interior 255 stays 255, background 0 stays 0.
  const clampedSens = Math.max(10, Math.min(90, options.sensitivity));
  const delta = (clampedSens - 50) / 40; // -1.0 .. +1.0

  if (Math.abs(delta) > 0.01) {
    const curved = new Uint8ClampedArray(total);
    // Gamma shift + gentle low-cut floor when tightening
    const gamma = Math.pow(2.4, delta); // ~0.42 at sens=10, 1.0 at sens=50, ~2.4 at sens=90
    const lowCut = delta > 0 ? delta * 0.24 : 0;

    for (let i = 0; i < total; i++) {
      const a = working[i];
      if (a === 0 || a === 255) {
        curved[i] = a;
        continue;
      }
      const norm = a / 255;
      if (norm <= lowCut) {
        curved[i] = 0;
        continue;
      }
      const remapped = lowCut > 0 ? (norm - lowCut) / (1 - lowCut) : norm;
      const adjusted = Math.pow(Math.max(0, Math.min(1, remapped)), gamma);
      curved[i] = Math.round(adjusted * 255);
    }
    working = curved;
  }

  // Optional boundary-only feathering (never softens solid interior)
  if (options.feather > 0) {
    const blurRadius = Math.max(1, Math.round(options.feather * 0.55));
    const blurred = boxBlurMask(working, width, height, blurRadius);
    const feathered = new Uint8ClampedArray(total);

    for (let i = 0; i < total; i++) {
      const orig = working[i];
      const bl = blurred[i];
      if (orig >= 250 && bl >= 242) {
        feathered[i] = 255;
      } else if (orig <= 4 && bl <= 8) {
        feathered[i] = 0;
      } else {
        // Blend original neural precision with gentle blur for clean hair/edge anti-aliasing
        feathered[i] = Math.round(orig * 0.45 + bl * 0.55);
      }
    }
    working = feathered;
  }

  // Clear near-invisible background mist so shadows and sticker borders stay spotless
  for (let i = 0; i < total; i++) {
    if (working[i] < 14) {
      working[i] = 0;
    }
  }

  return working;
}

/**
 * Applies a manual circular brush stroke (Erase or Restore) onto a mask in place.
 */
export function applyBrushStroke(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  stroke: BrushStroke
): void {
  const dx = stroke.x1 - stroke.x0;
  const dy = stroke.y1 - stroke.y0;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(1, stroke.radius * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));
  const r = Math.max(1, stroke.radius);
  const rSq = r * r;
  const innerR = stroke.softness === 'soft' ? r * 0.45 : r * 0.88;

  for (let s = 0; s <= steps; s++) {
    const t = steps === 0 ? 0 : s / steps;
    const cx = stroke.x0 + dx * t;
    const cy = stroke.y0 + dy * t;

    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(height - 1, Math.ceil(cy + r));

    for (let y = minY; y <= maxY; y++) {
      const py = y - cy;
      const pySq = py * py;
      const row = y * width;
      for (let x = minX; x <= maxX; x++) {
        const px = x - cx;
        const dSq = px * px + pySq;
        if (dSq > rSq) continue;

        const d = Math.sqrt(dSq);
        let strength = 1;
        if (d > innerR && r > innerR) {
          const edgeT = 1 - (d - innerR) / (r - innerR);
          strength = edgeT * edgeT * (3 - 2 * edgeT);
        }

        const idx = row + x;
        const current = mask[idx];
        if (stroke.mode === 'erase') {
          const target = Math.round(current * (1 - strength));
          if (target < current) mask[idx] = target;
        } else {
          const target = Math.round(current + (255 - current) * strength);
          if (target > current) mask[idx] = target;
        }
      }
    }
  }
}

/**
 * Composes original RGB pixels with the active alpha mask cleanly (lossless original RGB).
 */
export function composeCutout(
  sourceRgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number
): { rgba: Uint8ClampedArray; transparentRatio: number } {
  const total = width * height;
  const out = new Uint8ClampedArray(sourceRgba.length);
  let transparentCount = 0;

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = mask[i];
    if (a <= 2) {
      out[o] = 0;
      out[o + 1] = 0;
      out[o + 2] = 0;
      out[o + 3] = 0;
      transparentCount++;
      continue;
    }

    out[o] = sourceRgba[o];
    out[o + 1] = sourceRgba[o + 1];
    out[o + 2] = sourceRgba[o + 2];
    out[o + 3] = a;
  }

  return {
    rgba: out,
    transparentRatio: total > 0 ? transparentCount / total : 0,
  };
}
