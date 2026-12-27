import { Router } from 'express';
import User from '../models/User.js';
import { requireDatabase } from '../middleware/database.js';
import { authOtpRateLimit } from '../middleware/security.js';
import { serializeUser } from '../utils/serializers.js';
import {
  normalizeIndianMobile,
  sendOtp,
  verifyOtpService,
  getOtpProviderStatus,
  getPresentationModeStatus,
  isPresentationShowcasePhone,
} from '../services/otpService.js';

const ROLES = ['Farmer', 'Consumer', 'Trader'];
const LANGUAGES = ['en', 'hi', 'pb', 'mr', 'gu', 'bn', 'te', 'ta', 'kn'];

function cleanSignupProfile(body = {}) {
  const role = ROLES.includes(body.role) ? body.role : 'Farmer';
  const language = LANGUAGES.includes(body.language) ? body.language : 'en';
  const name = String(body.name || '').trim().slice(0, 80);
  const location = String(body.location || '').trim().slice(0, 160);
  return { role, language, name, location };
}

export default function authRouter({ sessionManager, requireAuth, otpSender = null }) {
  const router = Router();

  async function establishOtpUser(phone, body, res) {
    const profile = cleanSignupProfile(body);
    let user = await User.findOne({ phone });
    if (!user) {
      user = await User.create({
        phone,
        name: profile.name.length >= 2 ? profile.name : 'Farmer',
        role: profile.role,
        language: profile.language,
        location: profile.location,
        source: 'otp',
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
      });
    } else {
      // Never let client-supplied role overwrite an existing user's server-side role.
      user.phoneVerified = true;
      user.phoneVerifiedAt = new Date();
      if (profile.name.length >= 2 && (!user.name || user.name === 'Farmer')) user.name = profile.name;
      if (profile.location && !user.location) user.location = profile.location;
      await user.save();
    }
    sessionManager.set(res, user, 'otp');
    return user;
  }

  async function handleSendOtp(req, res, next) {
    try {
      const env = req.app.locals.env;
      const phone = normalizeIndianMobile(req.body?.phone);
      if (!phone) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid 10-digit Indian mobile number.',
          code: 'INVALID_PHONE',
        });
      }

      const result = await sendOtp(phone, {
        env,
        otpSender: req.app.locals.otpSender || otpSender,
        useWhatsApp: true,
      });

      if (!result.accepted) {
        const status = result.deliveryStatus === 'not_configured' ? 503 : 502;
        return res.status(status).json({
          success: false,
          sent: false,
          delivered: false,
          provider: result.provider,
          deliveryStatus: result.deliveryStatus,
          error: result.error || 'OTP delivery failed. Check provider configuration.',
          code: result.deliveryStatus === 'not_configured' ? 'OTP_PROVIDER_NOT_CONFIGURED' : 'OTP_DELIVERY_FAILED',
        });
      }

      const includePresentationOtp =
        env.PRESENTATION_MODE === 'true' &&
        result.provider === 'presentation' &&
        isPresentationShowcasePhone(phone) &&
        Boolean(result.presentationOtp);

      return res.json({
        success: true,
        sent: true,
        accepted: true,
        delivered: false,
        provider: result.provider,
        deliveryStatus: result.deliveryStatus,
        expiresAt: result.expiresAt,
        expiryMinutes: result.expiryMinutes,
        resendCooldownSeconds: result.resendCooldownSeconds,
        ...(includePresentationOtp
          ? {
              presentationOtp: result.presentationOtp,
              deliveryNotice: result.deliveryNotice,
            }
          : {}),
      });
    } catch (error) {
      if (error.code === 'OTP_RESEND_COOLDOWN') {
        res.set('Retry-After', String(error.retryAfterSeconds || 30));
        return res.status(429).json({
          success: false,
          error: error.message,
          code: error.code,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
      if (error.code === 'INVALID_PHONE') {
        return res.status(400).json({ success: false, error: error.message, code: error.code });
      }
      return next(error);
    }
  }

  async function handleVerifyOtp(req, res, next) {
    try {
      const env = req.app.locals.env;
      const phone = normalizeIndianMobile(req.body?.phone);
      const otp = String(req.body?.otp || req.body?.code || '').replace(/\s+/g, '');
      const result = await verifyOtpService(phone, otp, { env });
      if (!result.success || !result.otpValid) {
        const status = result.code === 'OTP_MAX_ATTEMPTS' ? 429 : 400;
        return res.status(status).json({
          success: false,
          error: result.error,
          code: result.code || 'OTP_VERIFICATION_FAILED',
          ...(result.remainingAttempts !== undefined ? { remainingAttempts: result.remainingAttempts } : {}),
        });
      }
      const user = await establishOtpUser(result.phone, req.body || {}, res);
      return res.json({
        success: true,
        authenticated: true,
        mode: 'otp',
        user: serializeUser(user),
      });
    } catch (error) {
      return next(error);
    }
  }

  router.get('/otp/status', (req, res) => {
    const env = req.app.locals.env;
    return res.json({ success: true, otp: getOtpProviderStatus(env) });
  });

  // Presentation mode status — safe for public consumption, no secrets leaked.
  router.get('/presentation/status', (req, res) => {
    const env = req.app.locals.env;
    return res.json({ success: true, presentation: getPresentationModeStatus(env) });
  });

  router.post('/otp/send', requireDatabase, authOtpRateLimit, handleSendOtp);
  router.post('/otp/verify', requireDatabase, authOtpRateLimit, handleVerifyOtp);

  // Unified legacy compatibility endpoint: omits otp => send, includes otp => verify.
  router.post('/otp', requireDatabase, authOtpRateLimit, async (req, res, next) => {
    if (req.body?.otp !== undefined && req.body?.otp !== '') {
      return handleVerifyOtp(req, res, next);
    }
    return handleSendOtp(req, res, next);
  });

  // Development demo: immediate login without OTP. Strictly disabled in production.
  router.post('/demo', requireDatabase, async (req, res, next) => {
    try {
      const env = req.app.locals.env;
      if (env.NODE_ENV === 'production' || (env.DEMO_AUTH_ENABLED !== 'true' && env.ALLOW_DEMO_AUTH !== 'true')) {
        return res.status(404).json({ success: false, error: 'Not found', code: 'NOT_FOUND' });
      }
      const name = String(req.body?.name || '').trim();
      const phone = normalizeIndianMobile(req.body?.phone);
      const role = req.body?.role || 'Farmer';
      const language = req.body?.language || 'en';
      const location = String(req.body?.location || '').trim();
      if (!LANGUAGES.includes(language) || location.length > 160) {
        return res.status(400).json({ success: false, error: 'Invalid language or location', code: 'VALIDATION_ERROR' });
      }
      if (name.length < 2 || name.length > 80 || !phone || !ROLES.includes(role)) {
        return res.status(400).json({ success: false, error: 'Valid name, 10-digit Indian mobile number, and role are required', code: 'VALIDATION_ERROR' });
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

  router.post('/logout', requireAuth, (req, res) => {
    sessionManager.clear(res);
    return res.json({ success: true });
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

  return router;
}
