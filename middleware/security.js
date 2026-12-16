export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), geolocation=(self), microphone=(self), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://www.gstatic.com https://www.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
      "img-src 'self' data: https:",
      "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://www.gstatic.com https://www.google.com",
      "frame-src https://www.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  });
  next();
}

export function configuredCors(req, res, next) {
  const origin = req.get('Origin');
  const allowed = String(req.app.locals.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',').map(value => value.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' });
    res.vary('Origin');
  }
  if (req.method === 'OPTIONS') {
    res.set({ 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With', 'Access-Control-Max-Age': '600' });
    return origin && !allowed.includes(origin) ? res.sendStatus(403) : res.sendStatus(204);
  }
  next();
}

function rateLimit(req, res, next, { max, windowMs, prefix }) {
  const buckets = req.app.locals.rateLimitBuckets || (req.app.locals.rateLimitBuckets = new Map());
  const key = `${prefix}:${req.ip}`;
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }
  current.count += 1;
  if (current.count > max) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ success: false, error: 'Too many requests. Try again later.', code: 'RATE_LIMITED' });
  }
  return next();
}

export function apiRateLimit(req, res, next) {
  const env = req.app.locals.env;
  const windowMs = Number(env.RATE_LIMIT_WINDOW_MS) || 60000;
  const isAi = req.path.startsWith('/api/ai') || req.path === '/api/chat' || req.path.startsWith('/api/translate') || req.path.startsWith('/api/translation');
  const max = Number(isAi ? env.AI_RATE_LIMIT_MAX : env.RATE_LIMIT_MAX) || (isAi ? 20 : 120);
  return rateLimit(req, res, next, { max, windowMs, prefix: isAi ? 'ai' : 'api' });
}

export function sanitizeBody(req, res, next) {
  const clean = (value, depth = 0) => {
    if (depth > 12 || !value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(item => clean(item, depth + 1));
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      output[key] = clean(item, depth + 1);
    }
    return output;
  };
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) req.body = clean(req.body);
  next();
}
