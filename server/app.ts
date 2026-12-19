import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { csrfProtection } from './middleware/auth.ts';
import { errorHandler } from './utils/errors.ts';
import healthRoutes from './routes/health.routes.ts';
import authRoutes from './routes/auth.routes.ts';
import catalogRoutes from './routes/catalog.routes.ts';
import inventoryRoutes from './routes/inventory.routes.ts';
import salesRoutes from './routes/sales.routes.ts';
import waitersRoutes from './routes/waiters.routes.ts';
import shiftsRoutes from './routes/shifts.routes.ts';
import expensesRoutes from './routes/expenses.routes.ts';
import reportsRoutes from './routes/reports.routes.ts';
import adminRoutes from './routes/admin.routes.ts';

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }));

  const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (process.env.APP_URL && origin === process.env.APP_URL.replace(/\/+$/, '')) {
        return callback(null, true);
      }
      if (allowedOrigins.length === 0) {
        try {
          const parsed = new URL(origin);
          if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname.endsWith('.run.app') || parsed.hostname.endsWith('.vercel.app')) {
            return callback(null, true);
          }
        } catch {
          return callback(null, false);
        }
      }
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  }));

  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());

  app.use('/api', rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many API requests.' } },
  }));

  app.use('/api', csrfProtection);

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api', catalogRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/sales', salesRoutes);
  app.use('/api/waiters', waitersRoutes);
  app.use('/api/shifts', shiftsRoutes);
  app.use('/api/expenses', expensesRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } });
  });

  app.use(errorHandler);
  return app;
}
