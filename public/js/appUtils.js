const ROUTES = new Set(['dashboard', 'localmarket', 'wholesale', 'demands', 'logistics', 'orders', 'mandi', 'profile']);
const ALIASES = { marketplace: 'wholesale', grouping: 'logistics', 'sec-orders': 'orders', 'sec-grouping': 'logistics', 'sec-localmarket': 'localmarket', 'sec-marketplace': 'wholesale', 'sec-demands': 'demands', 'sec-mandi': 'mandi', 'sec-profile': 'profile', 'sec-dashboard': 'dashboard' };

export function normalizeRoute(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '').split(/[?&]/)[0];
  const route = ALIASES[raw] || raw;
  return ROUTES.has(route) ? route : 'dashboard';
}

export function normalizeConfig(payload = {}) {
  const config = payload.config || payload.data?.config || payload.data || payload;
  const firebaseConfig = config.firebaseConfig || config.firebase?.config || (config.firebase?.apiKey ? config.firebase : null);
  return {
    ...config,
    demoAuthAllowed: Boolean(config.demoAuthAllowed ?? config.demoAuthEnabled ?? config.demoMode ?? config.auth?.demo ?? false),
    otp: config.otp || { configured: false, activeProvider: 'none', resendCooldownSeconds: 30, expiryMinutes: 5 },
    firebaseConfig: firebaseConfig?.apiKey && firebaseConfig?.projectId && firebaseConfig?.appId ? firebaseConfig : null,
    integrations: config.integrations || {},
  };
}

export function userInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'KS';
  return words.slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
}
