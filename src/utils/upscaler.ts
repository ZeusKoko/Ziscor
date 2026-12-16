export type UpscaleFactor = 1 | 2 | 4;

export interface UpscaleResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  effectiveScale: number;
}

const MAX_OUTPUT_DIMENSION = 4096;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/**
 * Catmull-Rom cubic interpolation kernel (a = -0.5) for crisp, low-ringing upscaling.
 */
function cubicWeight(x: number): number {
  const ax = Math.abs(x);
  if (ax <= 1) {
    return (1.5 * ax - 2.5) * ax * ax + 1;
  }
  if (ax < 2) {
    return ((-0.5 * ax + 2.5) * ax - 4) * ax + 2;
  }
  return 0;
}

/**
 * Calculates target dimensions while respecting MAX_OUTPUT_DIMENSION safety cap.
 */
export function computeUpscaledDimensions(
  width: number,
  height: number,
  scale: UpscaleFactor
): { width: number; height: number; effectiveScale: number } {
  if (scale === 1) {
    return { width, height, effectiveScale: 1 };
  }
  const maxSide = Math.max(width, height);
  const cappedScale = Math.min(scale, MAX_OUTPUT_DIMENSION / Math.max(1, maxSide));
  const outW = Math.max(1, Math.round(width * cappedScale));
  const outH = Math.max(1, Math.round(height * cappedScale));
  return {
    width: outW,
    height: outH,
    effectiveScale: Number((outW / Math.max(1, width)).toFixed(2)),
  };
}

/**
 * High-quality premultiplied-alpha Catmull-Rom bicubic upscaler with Contrast-Adaptive
 * Luminance Sharpening (CAS) and alpha silhouette crispness preservation.
 * Operates purely on RGBA buffers so it runs fast in browsers and is unit-testable in Node.
 */
export function upscaleRgba(
  sourceRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  scale: UpscaleFactor,
  sharpenStrength = 0.55
): UpscaleResult {
  if (scale === 1) {
    return {
      rgba: new Uint8ClampedArray(sourceRgba),
      width: srcW,
      height: srcH,
      effectiveScale: 1,
    };
  }

  const dims = computeUpscaledDimensions(srcW, srcH, scale);
  const dstW = dims.width;
  const dstH = dims.height;

  // Step 1: Premultiply source RGB by alpha to prevent dark fringes on transparent edges
  const srcPremul = new Float32Array(srcW * srcH * 4);
  for (let i = 0; i < srcW * srcH; i++) {
    const o = i * 4;
    const a = sourceRgba[o + 3] / 255;
    srcPremul[o] = sourceRgba[o] * a;
    srcPremul[o + 1] = sourceRgba[o + 1] * a;
    srcPremul[o + 2] = sourceRgba[o + 2] * a;
    srcPremul[o + 3] = sourceRgba[o + 3];
  }

  // Step 2: Separable Horizontal Catmull-Rom Pass (srcW x srcH -> dstW x srcH)
  const horiz = new Float32Array(dstW * srcH * 4);
  const scaleX = srcW / dstW;

  const xIndices = new Int32Array(dstW * 4);
  const xWeights = new Float32Array(dstW * 4);

  for (let x = 0; x < dstW; x++) {
    const srcX = (x + 0.5) * scaleX - 0.5;
    const base = Math.floor(srcX);
    let wSum = 0;
    for (let k = -1; k <= 2; k++) {
      const idx = Math.max(0, Math.min(srcW - 1, base + k));
      const w = cubicWeight(srcX - (base + k));
      xIndices[x * 4 + (k + 1)] = idx;
      xWeights[x * 4 + (k + 1)] = w;
      wSum += w;
    }
    if (wSum !== 0) {
      for (let k = 0; k < 4; k++) xWeights[x * 4 + k] /= wSum;
    }
  }

  for (let y = 0; y < srcH; y++) {
    const srcRow = y * srcW;
    const dstRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const xi = x * 4;
      const i0 = (srcRow + xIndices[xi]) * 4;
      const i1 = (srcRow + xIndices[xi + 1]) * 4;
      const i2 = (srcRow + xIndices[xi + 2]) * 4;
      const i3 = (srcRow + xIndices[xi + 3]) * 4;
      const w0 = xWeights[xi];
      const w1 = xWeights[xi + 1];
      const w2 = xWeights[xi + 2];
      const w3 = xWeights[xi + 3];

      const outIdx = (dstRow + x) * 4;
      horiz[outIdx] = srcPremul[i0] * w0 + srcPremul[i1] * w1 + srcPremul[i2] * w2 + srcPremul[i3] * w3;
      horiz[outIdx + 1] = srcPremul[i0 + 1] * w0 + srcPremul[i1 + 1] * w1 + srcPremul[i2 + 1] * w2 + srcPremul[i3 + 1] * w3;
      horiz[outIdx + 2] = srcPremul[i0 + 2] * w0 + srcPremul[i1 + 2] * w1 + srcPremul[i2 + 2] * w2 + srcPremul[i3 + 2] * w3;
      horiz[outIdx + 3] = srcPremul[i0 + 3] * w0 + srcPremul[i1 + 3] * w1 + srcPremul[i2 + 3] * w2 + srcPremul[i3 + 3] * w3;
    }
  }

  // Step 3: Separable Vertical Catmull-Rom Pass (dstW x srcH -> dstW x dstH)
  const scaled = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const srcY = (y + 0.5) * scaleY - 0.5;
    const base = Math.floor(srcY);
    const y0 = Math.max(0, Math.min(srcH - 1, base - 1)) * dstW;
    const y1 = Math.max(0, Math.min(srcH - 1, base)) * dstW;
    const y2 = Math.max(0, Math.min(srcH - 1, base + 1)) * dstW;
    const y3 = Math.max(0, Math.min(srcH - 1, base + 2)) * dstW;

    let w0 = cubicWeight(srcY - (base - 1));
    let w1 = cubicWeight(srcY - base);
    let w2 = cubicWeight(srcY - (base + 1));
    let w3 = cubicWeight(srcY - (base + 2));
    const wSum = w0 + w1 + w2 + w3;
    if (wSum !== 0) {
      w0 /= wSum;
      w1 /= wSum;
      w2 /= wSum;
      w3 /= wSum;
    }

    const outRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const i0 = (y0 + x) * 4;
      const i1 = (y1 + x) * 4;
      const i2 = (y2 + x) * 4;
      const i3 = (y3 + x) * 4;

      const pr = horiz[i0] * w0 + horiz[i1] * w1 + horiz[i2] * w2 + horiz[i3] * w3;
      const pg = horiz[i0 + 1] * w0 + horiz[i1 + 1] * w1 + horiz[i2 + 1] * w2 + horiz[i3 + 1] * w3;
      const pb = horiz[i0 + 2] * w0 + horiz[i1 + 2] * w1 + horiz[i2 + 2] * w2 + horiz[i3 + 2] * w3;
      const rawA = horiz[i0 + 3] * w0 + horiz[i1 + 3] * w1 + horiz[i2 + 3] * w2 + horiz[i3 + 3] * w3;

      // Tighten alpha slightly so upscaled cutout silhouettes stay crisp
      const aNorm = Math.max(0, Math.min(1, rawA / 255));
      const outIdx = (outRow + x) * 4;

      if (aNorm <= 0.015) {
        scaled[outIdx] = 0;
        scaled[outIdx + 1] = 0;
        scaled[outIdx + 2] = 0;
        scaled[outIdx + 3] = 0;
      } else {
        // Unpremultiply RGB cleanly
        const invA = 1 / aNorm;
        scaled[outIdx] = clampByte(pr * invA);
        scaled[outIdx + 1] = clampByte(pg * invA);
        scaled[outIdx + 2] = clampByte(pb * invA);
        // Subtle S-curve alpha edge sharpening
        const crispA =
          aNorm > 0.96
            ? 255
            : clampByte(((aNorm - 0.04) / 0.92) * 255);
        scaled[outIdx + 3] = crispA;
      }
    }
  }

  // Step 4: Contrast-Adaptive Luminance Sharpening (enhances fine detail without halos)
  if (sharpenStrength <= 0 || dstW < 3 || dstH < 3) {
    return {
      rgba: scaled,
      width: dstW,
      height: dstH,
      effectiveScale: dims.effectiveScale,
    };
  }

  const out = new Uint8ClampedArray(scaled);
  const amount = Math.max(0, Math.min(1.2, sharpenStrength));

  for (let y = 1; y < dstH - 1; y++) {
    const row = y * dstW;
    for (let x = 1; x < dstW - 1; x++) {
      const idx = (row + x) * 4;
      const a = scaled[idx + 3];
      if (a < 32) continue;

      const up = ((y - 1) * dstW + x) * 4;
      const dn = ((y + 1) * dstW + x) * 4;
      const lt = (row + x - 1) * 4;
      const rt = (row + x + 1) * 4;

      // Only sharpen when all 4 cardinal neighbors have alpha (prevents edge haloing)
      if (
        scaled[up + 3] < 128 ||
        scaled[dn + 3] < 128 ||
        scaled[lt + 3] < 128 ||
        scaled[rt + 3] < 128
      ) {
        continue;
      }

      const r = scaled[idx];
      const g = scaled[idx + 1];
      const b = scaled[idx + 2];

      const cLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const uLum = 0.299 * scaled[up] + 0.587 * scaled[up + 1] + 0.114 * scaled[up + 2];
      const dLum = 0.299 * scaled[dn] + 0.587 * scaled[dn + 1] + 0.114 * scaled[dn + 2];
      const lLum = 0.299 * scaled[lt] + 0.587 * scaled[lt + 1] + 0.114 * scaled[lt + 2];
      const rLum = 0.299 * scaled[rt] + 0.587 * scaled[rt + 1] + 0.114 * scaled[rt + 2];

      const avgNeighbor = (uLum + dLum + lLum + rLum) * 0.25;
      const minL = Math.min(cLum, uLum, dLum, lLum, rLum);
      const maxL = Math.max(cLum, uLum, dLum, lLum, rLum);
      const localContrast = maxL - minL;

      // Suppress sharpening on flat noise regions, boost on real detail edges
      const adaptiveWeight = localContrast > 6 ? amount * Math.min(1, localContrast / 45) : 0;
      const delta = (cLum - avgNeighbor) * adaptiveWeight;

      out[idx] = clampByte(r + delta);
      out[idx + 1] = clampByte(g + delta);
      out[idx + 2] = clampByte(b + delta);
    }
  }

  return {
    rgba: out,
    width: dstW,
    height: dstH,
    effectiveScale: dims.effectiveScale,
  };
}
