// Purpose: Configure the Express app, mount API routes, serve the frontend, and start the server.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { pool } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/auth.js';
import vehicleRoutes from './routes/vehicles.js';
import driverRoutes from './routes/drivers.js';
import routeRoutes from './routes/routes.js';
import tripRoutes from './routes/trips.js';
import bookingRoutes from './routes/bookings.js';
import maintenanceRoutes from './routes/maintenance.js';
import reportRoutes from './routes/reports.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.join(__dirname, '../frontend');

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:4000',
  'http://127.0.0.1:4000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
];

const allowAllOrigins = process.env.CORS_ORIGIN === '*';
const allowedOrigins = new Set(DEFAULT_ALLOWED_ORIGINS);
if (process.env.CORS_ORIGIN && !allowAllOrigins) {
  for (const origin of process.env.CORS_ORIGIN.split(',')) {
    const trimmed = origin.trim();
    if (trimmed) allowedOrigins.add(trimmed);
  }
}

const app = express();

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowAllOrigins || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS.`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// Health check endpoint (verifies API + DB connectivity without leaking secrets)
app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    next(err);
  }
});

// Domain API routes
app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/drivers', driverRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/reports', reportRoutes);

// Root entry & static frontend hosting (single-origin on http://localhost:4000)
app.get('/', (_req, res) => {
  res.redirect('/index.html');
});
app.use(express.static(frontendDir));

app.use(notFoundHandler);
app.use(errorHandler);

// Start server locally; export app for Vercel serverless
if (process.env.VERCEL !== '1' && process.env.NODE_ENV !== 'production') {
  app.listen(env.port, () => {
    console.log(`STFOMS app & API listening on http://localhost:${env.port}`);
  });
}

export default app;
