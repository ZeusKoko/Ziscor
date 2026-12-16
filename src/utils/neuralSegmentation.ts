import type { NeuralModelTier } from './cutoutEngine';

export interface NeuralProgress {
  percent: number;
  label: string;
}

function imageDataToPngBlob(imageData: ImageData): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Could not initialize canvas context.'));
      return;
    }
    ctx.putImageData(imageData, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode image buffer for segmentation.'));
    }, 'image/png');
  });
}

function extractAlphaFromPngBlob(
  blob: Blob,
  targetWidth: number,
  targetHeight: number
): Promise<Uint8ClampedArray> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('Could not read neural segmentation mask.');
        }
        ctx.clearRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
        const rgba = ctx.getImageData(0, 0, targetWidth, targetHeight).data;
        const mask = new Uint8ClampedArray(targetWidth * targetHeight);
        for (let i = 0; i < mask.length; i++) {
          mask[i] = rgba[i * 4 + 3];
        }
        URL.revokeObjectURL(url);
        resolve(mask);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode neural cutout result.'));
    };
    img.src = url;
  });
}

/**
 * Calls the server-side native ONNX ISNet background removal endpoint (/api/remove-bg)
 * and extracts a pixel-aligned 0..255 alpha matte matching the working image dimensions.
 */
export async function computeNeuralAlphaMask(
  sourceImageData: ImageData,
  model: NeuralModelTier,
  onProgress?: (progress: NeuralProgress) => void
): Promise<Uint8ClampedArray> {
  onProgress?.({
    percent: 18,
    label: model === 'medium' ? 'Running HD AI cutout...' : 'Removing background with AI...',
  });

  const inputBlob = await imageDataToPngBlob(sourceImageData);

  onProgress?.({
    percent: 45,
    label:
      model === 'medium'
        ? 'Extracting fine hair & edge detail...'
        : 'Separating subject from background...',
  });

  const response = await fetch(`/api/remove-bg?model=${encodeURIComponent(model)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'image/png',
    },
    body: inputBlob,
  });

  if (!response.ok) {
    let message = `Server cutout error (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Keep status message
    }
    throw new Error(message);
  }

  onProgress?.({ percent: 88, label: 'Refining transparent matte...' });
  const outputBlob = await response.blob();
  return extractAlphaFromPngBlob(outputBlob, sourceImageData.width, sourceImageData.height);
}
