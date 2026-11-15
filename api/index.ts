// Vercel serverless function: the single entry point for every /api/* request
// (vercel.json rewrites /api/(.*) here; Express routes on the original request path).
import app from '../server/app.ts';

export default app;
