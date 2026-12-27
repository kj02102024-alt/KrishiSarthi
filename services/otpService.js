import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { isWhatsAppConfigured, sendOtpMessage } from './whatsappService.js';

const DEFAULT_OTP_LENGTH = 6;
const DEFAULT_OTP_EXPIRY_MINUTES = 5;
const DEFAULT_OTP_MAX_ATTEMPTS = 3;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 30;
export const PRESENTATION_SHOWCASE_PHONES = Object.freeze(['9000000001', '9000000002', '9000000003']);

export function isPresentationShowcasePhone(phone) {
  const clean = normalizeIndianMobile(phone);
  return Boolean(clean && PRESENTATION_SHOWCASE_PHONES.includes(clean));
}

const otpSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, unique: true, index: true, trim: true },
    otpHash: { type: String, required: true },
    salt: { type: String, required: true },
    expiryAt: { type: Date, required: true, index: { expires: 0 } },
    lastSentAt: { type: Date, required: true, default: Date.now },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: DEFAULT_OTP_MAX_ATTEMPTS, min: 1 },
    consumed: { type: Boolean, default: false },
    deliveryProvider: { type: String, default: 'none' },
    deliveryStatus: { type: String, default: 'not_configured' },
    deliveryMessageId: { type: String, default: null },
  },
  { timestamps: true },
);

export const OtpRecord = mongoose.models.OtpRecord || mongoose.model('OtpRecord', otpSchema);

function getOtpSecret(env = process.env) {
  return String(env.OTP_SECRET || env.SESSION_SECRET || 'krishisarthi-development-only-otp-secret');
}

function getExpiryMinutes(env = process.env) {
  const value = Number.parseInt(env.OTP_EXPIRY_MINUTES, 10);
  return Number.isFinite(value) && value >= 1 && value <= 30 ? value : DEFAULT_OTP_EXPIRY_MINUTES;
}

function getMaxAttempts(env = process.env) {
  const value = Number.parseInt(env.OTP_MAX_ATTEMPTS, 10);
  return Number.isFinite(value) && value >= 1 && value <= 10 ? value : DEFAULT_OTP_MAX_ATTEMPTS;
}

function getResendCooldownSeconds(env = process.env) {
  const value = Number.parseInt(env.OTP_RESEND_COOLDOWN_SECONDS, 10);
  return Number.isFinite(value) && value >= 5 && value <= 300 ? value : DEFAULT_RESEND_COOLDOWN_SECONDS;
}

export function normalizeIndianMobile(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : '';
}

export function getOtpProviderStatus(env = process.env) {
  const whatsappConfigured = Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
  const whatsappTemplateConfigured = Boolean(env.WHATSAPP_OTP_TEMPLATE);
  const smsWebhookConfigured = Boolean(env.SMS_OTP_WEBHOOK_URL);
  const activeProvider = smsWebhookConfigured
    ? 'sms_webhook'
    : whatsappConfigured
      ? 'whatsapp'
      : 'none';
  return {
    configured: activeProvider !== 'none',
    activeProvider,
    whatsappConfigured,
    whatsappTemplateConfigured,
    smsWebhookConfigured,
    expiryMinutes: getExpiryMinutes(env),
    maxAttempts: getMaxAttempts(env),
    resendCooldownSeconds: getResendCooldownSeconds(env),
  };
}

/** Generate a cryptographically uniform numeric OTP. */
export function generateOtp(length = DEFAULT_OTP_LENGTH) {
  const digits = Math.max(4, Math.min(8, Number.parseInt(length, 10) || DEFAULT_OTP_LENGTH));
  const max = 10 ** digits;
  return crypto.randomInt(0, max).toString().padStart(digits, '0');
}

/** Hash OTP with per-record salt and server secret using HMAC-SHA256. */
export function hashOtp(otp, salt = '', env = process.env) {
  const value = String(otp ?? '');
  if (!salt) {
    // Legacy single-argument hash support for direct callers
    return crypto.createHash('sha256').update(value).digest('hex');
  }
  return crypto.createHmac('sha256', getOtpSecret(env)).update(`${salt}:${value}`).digest('hex');
}

/** Constant-time OTP verification with strict Buffer length checking. */
export function verifyOtp(otp, hashedOtp, salt = '', env = process.env) {
  if (typeof otp !== 'string' && typeof otp !== 'number') return false;
  if (typeof hashedOtp !== 'string' || !/^[a-f0-9]{64}$/i.test(hashedOtp)) return false;
  const candidateHex = hashOtp(String(otp), salt, env);
  const otpBuffer = Buffer.from(candidateHex, 'hex');
  const storedBuffer = Buffer.from(hashedOtp, 'hex');
  if (otpBuffer.length !== storedBuffer.length || otpBuffer.length !== 32) return false;
  return crypto.timingSafeEqual(otpBuffer, storedBuffer);
}

/** Persist a new hashed OTP record in MongoDB with TTL expiry and fresh salt. */
export async function storeOtp(phone, otp, options = {}) {
  const env = options.env || process.env;
  const cleanPhone = normalizeIndianMobile(phone);
  if (!cleanPhone) {
    const error = new Error('Enter a valid 10-digit Indian mobile number.');
    error.code = 'INVALID_PHONE';
    error.status = 400;
    throw error;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(String(otp), salt, env);
  const expiryMinutes = getExpiryMinutes(env);
  const maxAttempts = getMaxAttempts(env);
  const now = new Date();
  const expiryAt = new Date(now.getTime() + expiryMinutes * 60 * 1000);

  await OtpRecord.findOneAndUpdate(
    { phone: cleanPhone },
    {
      $set: {
        otpHash,
        salt,
        expiryAt,
        lastSentAt: now,
        attempts: 0,
        maxAttempts,
        consumed: false,
        deliveryProvider: options.deliveryProvider || 'none',
        deliveryStatus: options.deliveryStatus || 'not_configured',
        deliveryMessageId: options.deliveryMessageId || null,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );

  return { phone: cleanPhone, expiryAt, expiryMinutes, maxAttempts };
}

async function deliverViaSmsWebhook(phone, otp, expiryMinutes, env) {
  const url = String(env.SMS_OTP_WEBHOOK_URL || '').trim();
  if (!url) return { provider: 'sms_webhook', status: 'not_configured', accepted: false, messageId: null };
  let parsed;
  try {
    parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('Invalid URL protocol');
  } catch {
    return { provider: 'sms_webhook', status: 'invalid_config', accepted: false, messageId: null, error: 'SMS_OTP_WEBHOOK_URL must be an HTTP(S) URL' };
  }
  const headers = { 'Content-Type': 'application/json' };
  if (env.SMS_OTP_API_KEY) headers.Authorization = `Bearer ${env.SMS_OTP_API_KEY}`;
  try {
    const response = await fetch(parsed, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        phone: `+91${phone}`,
        nationalPhone: phone,
        otp,
        expiryMinutes,
        message: `Your KrishiSarthi verification code is ${otp}. It expires in ${expiryMinutes} minutes. Do not share this code.`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        provider: 'sms_webhook',
        status: 'provider_error',
        accepted: false,
        messageId: null,
        error: `SMS provider returned HTTP ${response.status}`,
      };
    }
    return {
      provider: 'sms_webhook',
      status: 'accepted',
      accepted: true,
      messageId: data?.messageId || data?.id || null,
    };
  } catch (err) {
    return {
      provider: 'sms_webhook',
      status: err?.name === 'TimeoutError' ? 'timeout' : 'network_error',
      accepted: false,
      messageId: null,
      error: 'Could not reach SMS OTP provider',
    };
  }
}

async function deliverOtp(phone, otp, expiryMinutes, { env = process.env, otpSender = null, useWhatsApp = true } = {}) {
  // Presentation mode: OTP is generated and stored in MongoDB, never delivered externally.
  // Strictly restricted to PRESENTATION_MODE=true AND the three seeded showcase numbers.
  // Arbitrary or real user phone numbers never receive a presentation OTP.
  if (env.PRESENTATION_MODE === 'true' && isPresentationShowcasePhone(phone)) {
    return {
      provider: 'presentation',
      status: 'accepted',
      accepted: true,
      messageId: null,
      error: null,
      presentationOtp: otp,
      deliveryNotice: 'Presentation mode — OTP for showcase account only (not sent via SMS or WhatsApp).',
    };
  }

  if (typeof otpSender === 'function') {
    const custom = await otpSender(phone, otp, { expiryMinutes });
    return {
      provider: custom?.provider || 'custom',
      status: custom?.status || (custom?.accepted ? 'accepted' : 'failed'),
      accepted: Boolean(custom?.accepted),
      messageId: custom?.messageId || null,
      error: custom?.error || null,
    };
  }

  if (env.SMS_OTP_WEBHOOK_URL) {
    return deliverViaSmsWebhook(phone, otp, expiryMinutes, env);
  }

  const envWhatsAppConfigured = Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
  if (useWhatsApp && envWhatsAppConfigured) {
    const waResult = await sendOtpMessage(phone, otp, expiryMinutes);
    return {
      provider: 'whatsapp',
      status: waResult.status,
      accepted: Boolean(waResult.accepted),
      messageId: waResult.messageId || null,
      error: waResult.error || null,
    };
  }

  return {
    provider: 'none',
    status: 'not_configured',
    accepted: false,
    messageId: null,
    error: 'No external OTP delivery provider (SMS_OTP_WEBHOOK_URL or WhatsApp Cloud API) is configured.',
  };
}

/**
 * Generate, persist, and attempt real OTP delivery.
 * Enforces 30s resend cooldown based on lastSentAt (NOT expiryAt).
 * Never claims delivery succeeded when a provider is unconfigured or rejects.
 */
export async function sendOtp(phone, options = {}) {
  const env = options.env || process.env;
  const cleanPhone = normalizeIndianMobile(phone);
  if (!cleanPhone) {
    const error = new Error('Enter a valid 10-digit Indian mobile number.');
    error.code = 'INVALID_PHONE';
    error.status = 400;
    throw error;
  }

  const cooldownSeconds = getResendCooldownSeconds(env);
  const existing = await OtpRecord.findOne({ phone: cleanPhone }).lean();
  const now = Date.now();
  if (existing?.lastSentAt) {
    const elapsedMs = now - new Date(existing.lastSentAt).getTime();
    const cooldownMs = cooldownSeconds * 1000;
    if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      const error = new Error(`Please wait ${retryAfterSeconds} second(s) before requesting another OTP.`);
      error.code = 'OTP_RESEND_COOLDOWN';
      error.status = 429;
      error.retryAfterSeconds = retryAfterSeconds;
      throw error;
    }
  }

  const otp = generateOtp(DEFAULT_OTP_LENGTH);
  const expiryMinutes = getExpiryMinutes(env);
  const delivery = await deliverOtp(cleanPhone, otp, expiryMinutes, options);

  const stored = await storeOtp(cleanPhone, otp, {
    env,
    deliveryProvider: delivery.provider,
    deliveryStatus: delivery.status,
    deliveryMessageId: delivery.messageId,
  });

  return {
    phone: cleanPhone,
    otpLength: DEFAULT_OTP_LENGTH,
    expiresAt: stored.expiryAt,
    expiryMinutes,
    resendCooldownSeconds: cooldownSeconds,
    provider: delivery.provider,
    deliveryStatus: delivery.status,
    accepted: delivery.accepted,
    delivered: false, // Meta/SMS 2xx only means accepted; real delivery requires status callback.
    error: delivery.accepted ? null : delivery.error,
    ...(delivery.presentationOtp !== undefined ? { presentationOtp: delivery.presentationOtp } : {}),
    ...(delivery.deliveryNotice !== undefined ? { deliveryNotice: delivery.deliveryNotice } : {}),
  };
}

/** Returns whether presentation mode is active (strictly showcase-phone-allowlisted). */
export function getPresentationModeStatus(env = process.env) {
  const enabled = env.PRESENTATION_MODE === 'true';
  return {
    enabled,
    activeProvider: enabled ? 'presentation' : null,
    showcaseOnly: true,
    notice: enabled
      ? 'Presentation mode is active for seeded showcase accounts only. OTPs are not delivered via SMS or WhatsApp.'
      : null,
  };
}

/**
 * Atomically verify an OTP against MongoDB.
 * Guarantees: 5-min expiry, max attempts (default 3), single-use, constant-time compare.
 */
export async function verifyOtpService(phone, userSuppliedOtp, options = {}) {
  const env = options.env || process.env;
  const cleanPhone = normalizeIndianMobile(phone);
  if (!cleanPhone) {
    return { success: false, otpValid: false, code: 'INVALID_PHONE', error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  const cleanOtp = String(userSuppliedOtp || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { success: false, otpValid: false, code: 'INVALID_OTP_FORMAT', error: 'Enter the complete 6-digit OTP.' };
  }

  const now = new Date();
  const existing = await OtpRecord.findOne({ phone: cleanPhone }).lean();
  if (!existing) {
    return { success: false, otpValid: false, code: 'OTP_NOT_FOUND', error: 'No OTP request found. Request a new verification code.' };
  }
  if (new Date(existing.expiryAt) <= now) {
    await OtpRecord.deleteOne({ _id: existing._id });
    return { success: false, otpValid: false, code: 'OTP_EXPIRED', error: 'OTP has expired. Request a new verification code.' };
  }
  if (existing.consumed) {
    await OtpRecord.deleteOne({ _id: existing._id });
    return { success: false, otpValid: false, code: 'OTP_USED', error: 'This OTP has already been used. Request a new code.' };
  }
  const maxAttempts = existing.maxAttempts || getMaxAttempts(env);
  if (existing.attempts >= maxAttempts) {
    await OtpRecord.deleteOne({ _id: existing._id });
    return { success: false, otpValid: false, code: 'OTP_MAX_ATTEMPTS', error: 'Maximum verification attempts exceeded. Request a new OTP.' };
  }

  // Atomically reserve an attempt slot before checking to prevent parallel brute force.
  const record = await OtpRecord.findOneAndUpdate(
    {
      _id: existing._id,
      consumed: false,
      expiryAt: { $gt: now },
      attempts: { $lt: maxAttempts },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );

  if (!record) {
    return { success: false, otpValid: false, code: 'OTP_UNAVAILABLE', error: 'OTP is no longer valid. Request a new verification code.' };
  }

  const isValid = verifyOtp(cleanOtp, record.otpHash, record.salt || '', env);
  if (!isValid) {
    const remaining = Math.max(0, maxAttempts - record.attempts);
    if (remaining === 0) {
      await OtpRecord.deleteOne({ _id: record._id });
      return {
        success: false,
        otpValid: false,
        code: 'OTP_MAX_ATTEMPTS',
        remainingAttempts: 0,
        error: 'Incorrect OTP. Maximum attempts exceeded; request a new OTP.',
      };
    }
    return {
      success: false,
      otpValid: false,
      code: 'OTP_INVALID',
      remainingAttempts: remaining,
      error: `Incorrect OTP. ${remaining} attempt(s) remaining.`,
    };
  }

  // Atomically consume so concurrent replay of the correct OTP cannot succeed twice.
  const consumed = await OtpRecord.findOneAndDelete({ _id: record._id, consumed: false });
  if (!consumed) {
    return { success: false, otpValid: false, code: 'OTP_USED', error: 'This OTP has already been used. Request a new code.' };
  }

  return { success: true, otpValid: true, code: null, error: null, phone: cleanPhone };
}
