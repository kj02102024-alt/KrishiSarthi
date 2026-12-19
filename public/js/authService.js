import { apiRequest } from './api.js';

export function normalizeIndianPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : '';
}

export function authFormPayload({ name, phone, role = 'Farmer', language = 'en', location = '' }) {
  const cleanPhone = normalizeIndianPhone(phone);
  if (!cleanPhone) throw new Error('Enter a valid Indian mobile number with 10 digits.');
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) throw new Error('Enter your full name.');
  if (!['Farmer', 'Consumer', 'Trader'].includes(role)) throw new Error('Select a valid role.');
  return { name: cleanName, phone: cleanPhone, role, language, location: String(location || '').trim() };
}

function responseUser(payload) {
  return payload?.user || payload?.data?.user || null;
}

export async function getPublicConfig() {
  return apiRequest('/api/config/public');
}

export async function restoreSession() {
  const payload = await apiRequest('/api/auth/session');
  return responseUser(payload);
}

export async function demoLogin(profile) {
  const payload = await apiRequest('/api/auth/demo', { method: 'POST', body: authFormPayload(profile) });
  return responseUser(payload);
}

export async function sendPhoneOtp(rawPhone) {
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) throw new Error('Enter a valid Indian mobile number with 10 digits.');
  const payload = await apiRequest('/api/auth/otp/send', {
    method: 'POST',
    body: { phone },
  });
  return { ...payload, phone, destination: `+91 ${phone}` };
}

export async function verifyPhoneOtp(code, profile) {
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) throw new Error('Enter the complete 6-digit verification code.');
  const cleanPhone = normalizeIndianPhone(profile?.phone);
  if (!cleanPhone) throw new Error('Enter a valid Indian mobile number with 10 digits.');
  const payload = await apiRequest('/api/auth/otp/verify', {
    method: 'POST',
    body: {
      phone: cleanPhone,
      otp: cleanCode,
      name: String(profile?.name || '').trim(),
      role: profile?.role || 'Farmer',
      language: profile?.language || 'en',
      location: String(profile?.location || '').trim(),
    },
  });
  return responseUser(payload);
}

export async function logout() {
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

export function clearRecaptcha() {
  // No-op: Firebase client reCAPTCHA is no longer required for server-side OTP authentication.
}
