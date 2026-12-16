import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeBackground } from '@imgly/background-removal-node';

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
