import { Router } from 'express';
import User from '../models/User.js';
import { serializeUser } from '../utils/serializers.js';

const ROLES = ['Farmer', 'Consumer', 'Trader'];

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export default function authRouter({ sessionManager, requireAuth }) {
  const router = Router();

  router.post('/demo', async (req, res, next) => {
    try {
      const env = req.app.locals.env;
      if (env.NODE_ENV === 'production' || (env.DEMO_AUTH_ENABLED !== 'true' && env.ALLOW_DEMO_AUTH !== 'true')) {
        return res.status(404).json({ success: false, error: 'Not found' });
      }
      const name = String(req.body?.name || '').trim();
      const phone = normalizePhone(req.body?.phone);
      const role = req.body?.role || 'Farmer';
      const language = req.body?.language || 'en';
      const location = String(req.body?.location || '').trim();
      if (!['en', 'hi', 'pb', 'mr', 'gu', 'bn', 'te', 'ta', 'kn'].includes(language) || location.length > 160) {
        return res.status(400).json({ success: false, error: 'Invalid language or location', code: 'VALIDATION_ERROR' });
      }
      if (name.length < 2 || name.length > 80 || !/^\d{10}$/.test(phone) || !ROLES.includes(role)) {
        return res.status(400).json({ success: false, error: 'Valid name, 10-digit phone, and role are required', code: 'VALIDATION_ERROR' });
      }
      const profileUpdates = { name, role, language, source: 'demo' };
      if (location) profileUpdates.location = location;
      const user = await User.findOneAndUpdate(
        { phone },
        { $set: profileUpdates },
        { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
      sessionManager.set(res, user, 'demo');
      return res.json({ success: true, authenticated: true, mode: 'demo', user: serializeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/firebase', async (req, res, next) => {
    try {
      const verify = req.app.locals.verifyFirebaseToken;
      if (!verify) {
        return res.status(503).json({
          success: false,
          error: 'Firebase Admin is not configured',
          code: 'FIREBASE_NOT_CONFIGURED',
        });
      }
      const idToken = String(req.body?.idToken || '').trim();
      if (!idToken) {
        return res.status(400).json({ success: false, error: 'Firebase ID token is required', code: 'VALIDATION_ERROR' });
      }
      let decoded;
      try {
        decoded = await verify(idToken);
      } catch {
        return res.status(401).json({ success: false, error: 'Invalid or expired Firebase ID token', code: 'INVALID_FIREBASE_TOKEN' });
      }
      if (!decoded?.uid) {
        return res.status(401).json({ success: false, error: 'Firebase token has no subject', code: 'INVALID_FIREBASE_TOKEN' });
      }
      const phone = normalizePhone(decoded.phone_number);
      let user = await User.findOne({ firebaseUid: decoded.uid });
      if (!user && /^\d{10}$/.test(phone)) user = await User.findOne({ phone });
      const trustedRole = ROLES.includes(decoded.role) ? decoded.role : null;
      if (!user) {
        user = await User.create({
          firebaseUid: decoded.uid,
          phone: /^\d{10}$/.test(phone) ? phone : undefined,
          name: String(decoded.name || 'KrishiSarthi User').slice(0, 80),
          role: trustedRole || 'Consumer',
          source: 'firebase',
        });
      } else {
        user.firebaseUid = decoded.uid;
        if (decoded.name) user.name = String(decoded.name).slice(0, 80);
        if (trustedRole) user.role = trustedRole;
        user.source = 'firebase';
        await user.save();
      }
      sessionManager.set(res, user, 'firebase');
      return res.json({ success: true, authenticated: true, mode: 'firebase', user: serializeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/session', (req, res) => {
    if (!req.user) {
      return res.json({ success: true, authenticated: false, user: null });
    }
    return res.json({
      success: true,
      authenticated: true,
      mode: req.authMode,
      user: serializeUser(req.user),
    });
  });

  router.post('/logout', requireAuth, (req, res) => {
    sessionManager.clear(res);
    return res.json({ success: true });
  });

  return router;
}
