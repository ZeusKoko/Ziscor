export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export function validateImageFile(file: { name: string; type: string; size: number }): FileValidationResult {
  if (!file.type || !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const extOk = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'].includes(ext);
    if (!extOk) {
      return {
        valid: false,
        error: 'Unsupported format. Please upload a PNG, JPG, or WebP image.',
      };
    }
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'The selected file appears to be empty.',
    };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: 'Image exceeds the 15 MB limit. Please choose a smaller file.',
    };
  }

  return { valid: true };
}

export function buildPngDownloadName(
  originalName: string,
  scale: 1 | 2 | 4,
  framePreset?: 'original' | 'trim' | '1:1' | '4:5'
): string {
  const withoutExt = originalName.replace(/\.[^/.]+$/, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const base = slug || 'cutout';
  const frameSuffix =
    framePreset && framePreset !== 'original'
      ? `-${framePreset.replace(':', 'x')}`
      : '';
  const scaleSuffix = scale > 1 ? `-${scale}x` : '';
  return `ziscor-${base}${frameSuffix}${scaleSuffix}.png`;
}

export type UpscaleExportFormat = 'png' | 'jpeg' | 'webp';

export function buildUpscaledDownloadName(
  originalName: string,
  scale: 1 | 2 | 4,
  format: UpscaleExportFormat = 'png'
): string {
  const withoutExt = originalName.replace(/\.[^/.]+$/, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const base = slug || 'image';
  const ext = format === 'jpeg' ? 'jpg' : format;
  return `ziscor-${base}-${scale}x.${ext}`;
}

export function formatPixelDimensions(width: number, height: number): string {
  return `${width.toLocaleString('en-US')} × ${height.toLocaleString('en-US')} px`;
}
