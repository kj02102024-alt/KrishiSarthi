import { apiRequest } from './api.js';

let firebaseAuth = null;
let confirmationResult = null;
let recaptchaVerifier = null;
let firebaseModules = null;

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

export async function logout() {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } finally {
    confirmationResult = null;
    if (firebaseAuth) await firebaseAuth.signOut().catch(() => {});
  }
}

export async function initializeFirebase(firebaseConfig) {
  if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId || !firebaseConfig?.appId) {
    throw new Error('Firebase phone authentication is not configured.');
  }
  if (firebaseAuth) return;
  const [appModule, authModule] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'),
  ]);
  firebaseModules = { appModule, authModule };
  const app = appModule.getApps().length ? appModule.getApp() : appModule.initializeApp(firebaseConfig);
  firebaseAuth = authModule.getAuth(app);
  firebaseAuth.useDeviceLanguage();
}

export async function sendFirebaseOtp(rawPhone, containerId = 'recaptcha-container') {
  if (!firebaseAuth || !firebaseModules) throw new Error('Firebase is not initialized.');
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) throw new Error('Enter a valid Indian mobile number with 10 digits.');
  if (recaptchaVerifier) {
    try { recaptchaVerifier.clear(); } catch { /* a consumed verifier is already invalid */ }
  }
  const { RecaptchaVerifier, signInWithPhoneNumber } = firebaseModules.authModule;
  recaptchaVerifier = new RecaptchaVerifier(firebaseAuth, containerId, { size: 'invisible' });
  await recaptchaVerifier.render();
  confirmationResult = await signInWithPhoneNumber(firebaseAuth, `+91${phone}`, recaptchaVerifier);
  return `+91${phone}`;
}

export async function verifyFirebaseOtp(code, profile) {
  if (!confirmationResult) throw new Error('No phone verification request exists. Request a new OTP.');
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) throw new Error('Enter the complete 6-digit verification code.');
  const result = await confirmationResult.confirm(cleanCode);
  const idToken = await result.user.getIdToken();
  const cleanProfile = authFormPayload({ ...profile, phone: result.user.phoneNumber || profile.phone });
  const payload = await apiRequest('/api/auth/firebase', {
    method: 'POST',
    body: { idToken, profile: cleanProfile },
  });
  confirmationResult = null;
  return responseUser(payload);
}

export function clearRecaptcha() {
  if (recaptchaVerifier) {
    try { recaptchaVerifier.clear(); } catch { /* no-op */ }
  }
  recaptchaVerifier = null;
  confirmationResult = null;
}
