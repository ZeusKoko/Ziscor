import type { UpscaleExportFormat } from './fileValidation';

export type UpscalePresetId = 'photo' | 'denoise' | 'graphic';

export interface UpscalePresetMeta {
  id: UpscalePresetId;
  label: string;
  hint: string;
  defaultSharpen: number;
  defaultClarity: number;
}

export const UPSCALER_PRESETS: readonly UpscalePresetMeta[] = [
  {
    id: 'photo',
    label: 'Photo Crisp',
    hint: 'Balanced Lanczos3 detail recovery and natural micro-contrast',
    defaultSharpen: 65,
    defaultClarity: 35,
  },
  {
    id: 'denoise',
    label: 'Denoise',
    hint: 'Cleans JPEG compression artifacts and grain before sharpening',
    defaultSharpen: 58,
    defaultClarity: 25,
  },
  {
    id: 'graphic',
    label: 'Graphic',
    hint: 'High-edge precision for logos, illustrations, and crisp text',
    defaultSharpen: 82,
    defaultClarity: 45,
  },
] as const;

export interface ParsedUpscaleParams {
  scale: 2 | 4;
  preset: UpscalePresetId;
  sharpen: number;
  clarity: number;
  format: UpscaleExportFormat;
}

export const MAX_SERVER_UPSCALE_EDGE = 4096;

export function parseUpscaleParams(query: Record<string, unknown>): ParsedUpscaleParams {
  const rawScale = Number(query.scale);
  const scale: 2 | 4 = rawScale === 4 ? 4 : 2;

  const rawPreset = typeof query.preset === 'string' ? query.preset : 'photo';
  const preset: UpscalePresetId =
    rawPreset === 'denoise' || rawPreset === 'graphic' ? rawPreset : 'photo';

  const rawSharpen = Number(query.sharpen);
  const sharpen = Number.isFinite(rawSharpen)
    ? Math.max(0, Math.min(100, Math.round(rawSharpen)))
    : 65;

  const rawClarity = Number(query.clarity);
  const clarity = Number.isFinite(rawClarity)
    ? Math.max(0, Math.min(100, Math.round(rawClarity)))
    : 35;

  const rawFormat = typeof query.format === 'string' ? query.format.toLowerCase() : 'png';
  const format: UpscaleExportFormat =
    rawFormat === 'jpeg' || rawFormat === 'jpg'
      ? 'jpeg'
      : rawFormat === 'webp'
      ? 'webp'
      : 'png';

  return { scale, preset, sharpen, clarity, format };
}

export function computeServerUpscaleDims(
  srcWidth: number,
  srcHeight: number,
  scale: 2 | 4
): { width: number; height: number } {
  const maxSide = Math.max(1, srcWidth, srcHeight);
  const targetMax = Math.min(MAX_SERVER_UPSCALE_EDGE, maxSide * scale);
  const ratio = targetMax / maxSide;
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
