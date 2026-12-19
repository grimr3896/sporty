import { createApiApp } from '../server/app.ts';

// Vercel Serverless Function adapter exposing all /api/* Express routes without architectural changes.
const app = createApiApp();

export default app;
