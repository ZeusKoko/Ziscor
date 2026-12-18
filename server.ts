import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';
import { computeServerUpscaleDims, parseUpscaleParams } from './src/utils/upscalePresets';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MODELS = new Set<'small' | 'medium'>(['small', 'medium']);
const ALLOWED_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/avif',
  'image/gif',
]);

async function startServer() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post(
    '/api/remove-bg',
    express.raw({
      type: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
      limit: '18mb',
    }),
    async (req, res) => {
      try {
        const rawType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (!ALLOWED_CONTENT_TYPES.has(rawType)) {
          res.status(400).json({ error: 'Unsupported image format. Send PNG, JPG, or WebP.' });
          return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty image payload.' });
          return;
        }

        const requestedModel =
          typeof req.query.model === 'string' && ALLOWED_MODELS.has(req.query.model as 'small' | 'medium')
            ? (req.query.model as 'small' | 'medium')
            : 'small';

        const inputBlob = new Blob([new Uint8Array(req.body)], { type: rawType });
        const outputBlob = await removeBackground(inputBlob, {
          model: requestedModel,
          output: {
            format: 'image/png',
            quality: 1,
          },
        });

        const outputBuffer = Buffer.from(await outputBlob.arrayBuffer());
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).send(outputBuffer);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Background segmentation failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/upscale',
    express.raw({
      type: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/avif', 'image/gif'],
      limit: '18mb',
    }),
    async (req, res) => {
      const startedAt = Date.now();
      try {
        const rawType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (!ALLOWED_CONTENT_TYPES.has(rawType)) {
          res.status(400).json({ error: 'Unsupported image format. Send PNG, JPG, WebP, or AVIF.' });
          return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty image payload.' });
          return;
        }

        const params = parseUpscaleParams(req.query as Record<string, unknown>);
        const oriented = await sharp(req.body).rotate().toBuffer({ resolveWithObject: true });
        const srcWidth = oriented.info.width;
        const srcHeight = oriented.info.height;
        const hasAlpha = oriented.info.channels === 4;

        if (!srcWidth || !srcHeight) {
          res.status(400).json({ error: 'Could not read image dimensions.' });
          return;
        }

        const target = computeServerUpscaleDims(srcWidth, srcHeight, params.scale);
        const sharpenNorm = params.sharpen / 100;
        const clarityNorm = params.clarity / 100;

        // Stage 1: Optional pre-upscale edge-preserving denoise for compressed/noisy photos
        let workingBuf: Buffer = oriented.data;
        if (params.preset === 'denoise') {
          workingBuf = await sharp(workingBuf).median(3).toBuffer();
        }

        // Stage 2: Progressive Lanczos3 super-sampling (two steps for 4x yields cleaner diagonals)
        if (params.scale === 4 && target.width > srcWidth * 2 && target.height > srcHeight * 2) {
          const midW = Math.round((srcWidth + target.width) * 0.5);
          const midH = Math.round((srcHeight + target.height) * 0.5);
          workingBuf = await sharp(workingBuf)
            .resize(midW, midH, { kernel: sharp.kernel.lanczos3, fastShrinkOnLoad: false })
            .sharpen({ sigma: 0.9, m1: 0.3, m2: 1.4 })
            .toBuffer();
        }

        let pipeline = sharp(workingBuf).resize(target.width, target.height, {
          kernel: sharp.kernel.lanczos3,
          fastShrinkOnLoad: false,
        });

        // Stage 3: Optical unsharp mask & local micro-contrast clarity
        if (params.sharpen > 0) {
          if (params.preset === 'graphic') {
            pipeline = pipeline.sharpen({
              sigma: 0.8 + sharpenNorm * 0.9,
              m1: 0.7 + sharpenNorm * 0.6,
              m2: 2.0 + sharpenNorm * 3.8,
              x1: 1.5,
              y2: 12,
              y3: 24,
            });
          } else if (params.preset === 'denoise') {
            pipeline = pipeline.sharpen({
              sigma: 1.1 + sharpenNorm * 1.3,
              m1: 0.15,
              m2: 1.6 + sharpenNorm * 3.2,
              x1: 3.0,
              y2: 10,
              y3: 20,
            });
          } else {
            pipeline = pipeline.sharpen({
              sigma: 1.0 + sharpenNorm * 1.4,
              m1: 0.4 + sharpenNorm * 0.6,
              m2: 1.4 + sharpenNorm * 3.2,
              x1: 2.0,
              y2: 10,
              y3: 22,
            });
          }
        }

        if (params.clarity > 0) {
          // Gentle tonal micro-contrast & color vitality without crushing highlights/shadows
          const contrastGain = 1 + clarityNorm * 0.08;
          const contrastOffset = -128 * (contrastGain - 1);
          pipeline = pipeline
            .linear(contrastGain, contrastOffset)
            .modulate({
              saturation: 1 + clarityNorm * (params.preset === 'graphic' ? 0.1 : 0.07),
            });
        }

        // Stage 4: Format encoding
        let contentType = 'image/png';
        if (params.format === 'jpeg') {
          contentType = 'image/jpeg';
          if (hasAlpha) {
            pipeline = pipeline.flatten({ background: '#FFFFFF' });
          }
          pipeline = pipeline.jpeg({ quality: 95, mozjpeg: true });
        } else if (params.format === 'webp') {
          contentType = 'image/webp';
          pipeline = pipeline.webp({ quality: 94, effort: 4 });
        } else {
          pipeline = pipeline.png({ compressionLevel: 6 });
        }

        const out = await pipeline.toBuffer({ resolveWithObject: true });

        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Source-Width', String(srcWidth));
        res.setHeader('X-Source-Height', String(srcHeight));
        res.setHeader('X-Output-Width', String(out.info.width));
        res.setHeader('X-Output-Height', String(out.info.height));
        res.setHeader('X-Output-Bytes', String(out.data.length));
        res.setHeader('X-Processing-Ms', String(Date.now() - startedAt));
        res.status(200).send(out.data);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Image upscaling failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ziscor server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ziscor server:', err);
  process.exit(1);
});
