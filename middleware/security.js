export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), geolocation=(self), microphone=(self), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
      "img-src 'self' data: https:",
      "connect-src 'self'",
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
  const max = Number(isAi ? env.AI_RATE_LIMIT_MAX || 20 : env.RATE_LIMIT_MAX || 120);
  return rateLimit(req, res, next, { max, windowMs, prefix: isAi ? 'ai' : 'api' });
}

export function authOtpRateLimit(req, res, next) {
  const env = req.app.locals.env;
  const windowMs = Number(env.OTP_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
  const max = Number(env.OTP_RATE_LIMIT_MAX) || 15;
  return rateLimit(req, res, next, { max, windowMs, prefix: 'otp' });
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

/**
 * Check that the requesting user owns or has authority over a resource.
 * Works with both MongoDB _id and phone-based identification.
 */
export function ownResource(document, user) {
  if (!document || !user) return false;
  const value = document.toObject ? document.toObject() : document;
  const userObj = user.toObject ? user.toObject() : user;

  // Check MongoDB _id ownership
  if (value.owner && userObj._id) {
    return value.owner.toString() === userObj._id.toString();
  }
  if (value.farmerId && userObj._id) {
    return value.farmerId.toString() === userObj._id.toString();
  }

  // Check phone-based ownership
  if (value.phone && userObj.phone) {
    return value.phone === userObj.phone;
  }

  // Check if user is buyer or seller in an order
  if (value.buyer && userObj._id) {
    return value.buyer.toString() === userObj._id.toString();
  }
  if (value.seller && userObj._id) {
    return value.seller.toString() === userObj._id.toString();
  }

  return false;
}

/**
 * Role-based authorization middleware.
 * Only users with the specified roles can access the route.
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient role permissions', code: 'FORBIDDEN' });
    }
    return next();
  };
}

/**
 * Validate that the user owns the resource they're trying to access.
 * Uses MongoDB _id comparison or phone number matching.
 */
function requireOwnership(documentLookupFn) {
  return async (req, res, next) => {
    try {
      const user = req.user;
      if (!user) {
        return res.status(401).json({ success: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
      }

      const doc = await documentLookupFn(req.params.id || req.params.slug || req.body._id);
      if (!doc) {
        return res.status(404).json({ success: false, error: 'Resource not found', code: 'NOT_FOUND' });
      }

      if (!ownResource(doc, user)) {
        return res.status(403).json({ success: false, error: 'You do not own this resource', code: 'FORBIDDEN' });
      }

      req.ownedResource = doc;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

/**
 * Validate request body fields with strict type checking.
 */
function validateBody(schema) {
  return (req, res, next) => {
    const errors = [];
    const allowed = (key) => !key.startsWith('$') && !key.includes('.') && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

    for (const [key, value] of Object.entries(schema)) {
      if (!allowed(key)) {
        errors.push(`Invalid field: ${key}`);
        continue;
      }
      const val = req.body[key];
      const expectedType = schema[key].type;
      if (expectedType && typeof val !== expectedType) {
        errors.push(`Field ${key} expected ${expectedType}, got ${typeof val}`);
      }
      if (schema[key].min !== undefined && typeof val === 'number' && val < schema[key].min) {
        errors.push(`Field ${key} must be >= ${schema[key].min}`);
      }
      if (schema[key].max !== undefined && typeof val === 'number' && val > schema[key].max) {
        errors.push(`Field ${key} must be <= ${schema[key].max}`);
      }
      if (schema[key].pattern && typeof val === 'string' && !new RegExp(schema[key].pattern).test(val)) {
        errors.push(`Field ${key} does not match pattern ${schema[key].pattern}`);
      }
    }

    // Check for disallowed keys
    for (const key of Object.keys(req.body)) {
      if (!schema[key] && !key.startsWith('$')) {
        errors.push(`Unexpected field: ${key}`);
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({ success: false, error: errors.join(', '), code: 'VALIDATION_ERROR' });
    }
    next();
  };
}

/**
 * Safe JSON parsing with error handling.
 */
function safeJsonParse(req, res, next) {
  try {
    if (req.rawBody && Buffer.isBuffer(req.rawBody)) {
      req.body = JSON.parse(req.rawBody.toString('utf8'));
    }
    next();
  } catch (e) {
    res.status(400).json({ success: false, error: 'Invalid JSON body', code: 'INVALID_JSON' });
  }
}