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
    // Under `npm run dev:local` the Firebase CLI sets FIREBASE_AUTH_EMULATOR_HOST for this process;
    // hand it to the browser bundle so sign-in also uses the emulator.
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      process.env.VITE_FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
      console.log(`Using Firebase emulators: auth ${process.env.FIREBASE_AUTH_EMULATOR_HOST}, firestore ${process.env.FIRESTORE_EMULATOR_HOST}`);
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    host.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    host.use(express.static(distPath));
    host.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  host.listen(PORT, () => {
    console.log(`FreshFruits ${isProduction ? 'production' : 'dev'} server on http://localhost:${PORT}`);
  });
}

startServer();
