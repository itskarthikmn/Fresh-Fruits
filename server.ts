// Local development / self-hosted entry point. On Vercel the same Express app is served by
// api/index.ts as a serverless function and the frontend is served from dist/ by Vercel's CDN.
import 'dotenv/config';
import express from 'express';
import path from 'path';
import app from './server/app.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production' || process.argv.includes('--production');

async function startServer() {
  const host = express();
  host.use(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    host.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    host.use(express.static(distPath));
    host.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  host.listen(PORT, () => {
    console.log(`FreshBasket ${isProduction ? 'production' : 'dev'} server on http://localhost:${PORT}`);
  });
}

startServer();
