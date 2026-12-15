import express from 'express';
import cookieSession from 'cookie-session';
import path from 'node:path';
import { loadConfig } from './config.js';
import { createSequelize, installDatabaseInvariants, prepareDatabase } from './db.js';
import { defineModels } from './models.js';
import { createAttachUser } from './auth/middleware.js';
import { authRouter } from './routes/auth.js';
import { eventsRouter } from './routes/events.js';
import { reservationsRouter } from './routes/reservations.js';
import { ticketsRouter } from './routes/tickets.js';
import { adminRouter } from './routes/admin.js';
import { errorHandler } from './errors.js';
import { createPaymentClient } from './services/payment-client.js';

export async function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const sequelize = createSequelize(config.dbPath);
  await prepareDatabase(sequelize);
  const models = defineModels(sequelize);
  await sequelize.sync();
  await installDatabaseInvariants(sequelize);

  const paymentClient = createPaymentClient({
    baseUrl: config.paymentUrl,
    timeoutMs: config.paymentTimeoutMs,
    faultMode: config.paymentFaultMode,
  });

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      // Inline style attributes are used for small layout tweaks in the views; scripts stay strictly self-hosted.
      "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
    );
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  app.use(
    cookieSession({
      name: 'sid',
      keys: [config.sessionSecret],
      maxAge: config.sessionMaxAgeMs,
      httpOnly: true,
      sameSite: 'lax',
      secure: config.env === 'production',
    }),
  );
  app.use(createAttachUser({ models }));

  app.use('/api/auth', authRouter({ models }));
  app.use('/api/events', eventsRouter({ models }));
  app.use(
    '/api/reservations',
    reservationsRouter({ models, config, paymentClient }),
  );
  app.use('/api/tickets', ticketsRouter({ models }));
  app.use('/api/admin', adminRouter({ models }));

  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    });
  });

  const publicDir = path.join(config.root, 'public');
  app.use(express.static(publicDir, { maxAge: config.env === 'production' ? '1h' : 0 }));
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.accepts('html')) {
      return res.sendFile(path.join(publicDir, 'index.html'));
    }
    return next();
  });

  app.use(errorHandler);

  async function close() {
    await sequelize.close();
  }

  return { app, config, models, sequelize, paymentClient, close };
}
