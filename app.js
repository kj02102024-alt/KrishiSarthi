import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { createSessionManager } from './utils/session.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { securityHeaders, configuredCors, apiRateLimit, sanitizeBody } from './middleware/security.js';
import authRouter from './routes/auth.js';
import configRouter from './routes/config.js';
import { createFirebaseVerifier } from './config/firebase.js';
import localMarketRouter from './routes/localMarket.js';
import wholesaleRouter from './routes/wholesale.js';
import listingsRouter from './routes/listings.js';
import demandsRouter from './routes/demands.js';
import ordersRouter from './routes/orders.js';
import logisticsRouter from './routes/logistics.js';
import usersRouter from './routes/users.js';
import mandiRouter from './routes/mandi.js';
import dashboardRouter from './routes/dashboard.js';
import notificationsRouter from './routes/notifications.js';
import chatRouter from './routes/chat.js';
import translateRouter from './routes/translate.js';
import webhookRouter from './routes/webhook.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'public');

export function createApp(options = {}) {
  const env = options.env || process.env;
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
  app.locals.env = env;

  app.use(securityHeaders);
  app.use(configuredCors);
  app.use(express.json({
    limit: '256kb',
    verify: (req, res, buffer) => { req.rawBody = Buffer.from(buffer); },
  }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(sanitizeBody);

  const health = (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    return res.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'degraded',
      service: 'KrishiSarthi Backend',
      mongo: connected ? 'connected' : 'disconnected',
      database: connected ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  };
  app.get(['/health', '/api/health'], health);
  app.use('/api', apiRateLimit);

  const sessionManager = createSessionManager(env);
  const auth = createAuthMiddleware(sessionManager);
  const verifyFirebaseToken = options.verifyFirebaseToken || createFirebaseVerifier(env);
  app.locals.sessionManager = sessionManager;
  app.locals.auth = auth;
  app.locals.otpSender = options.otpSender || null;
  app.locals.verifyFirebaseToken = verifyFirebaseToken;
  app.locals.whatsAppConfigured = Boolean(
    env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
  );

  app.use('/api/auth', auth.optionalAuth, authRouter({ sessionManager, otpSender: options.otpSender || null, ...auth }));
  app.use('/api/config', configRouter);
  app.use('/api', auth.optionalAuth);
  app.use('/api/local-market', localMarketRouter);
  app.use('/api/wholesale', wholesaleRouter);
  app.use('/api/listings', listingsRouter);
  app.use('/api/demands', demandsRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/logistics', logisticsRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/mandi', mandiRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api', chatRouter);
  app.use('/api/translation', translateRouter);
  app.use('/api/translate', translateRouter);
  app.use('/webhook', webhookRouter);

  app.use(express.static(PUBLIC_DIR, { dotfiles: 'deny', index: false, fallthrough: true }));
  app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  app.use((req, res) => {
    res.status(404).json({ success: false, error: 'Not found', code: 'NOT_FOUND' });
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let status = error.status || 500;
    let code = error.code || 'INTERNAL_ERROR';
    let message = error.message || 'Internal server error';
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = 'Invalid request data';
    } else if (error.code === 11000) {
      status = 409;
      code = 'DUPLICATE_RESOURCE';
      message = 'Resource already exists';
    } else if (error instanceof SyntaxError && error.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Invalid JSON body';
    }
    if (status >= 500) {
      console.error(error);
      message = 'Internal server error';
    }
    return res.status(status).json({ success: false, error: message, code });
  });
  return app;
}

export default createApp;
