import crypto from 'node:crypto';

export const SESSION_COOKIE = 'krishisarthi_session';
const DEFAULT_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function signature(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSessionManager(env = process.env) {
  const secret = env.SESSION_SECRET || 'krishisarthi-development-only-session-secret';
  const secure = env.NODE_ENV === 'production';
  const maxAge = Number(env.SESSION_MAX_AGE_SECONDS) || DEFAULT_MAX_AGE_SECONDS;

  function issue(user, mode) {
    const payload = base64url(JSON.stringify({
      sub: String(user._id || user.id),
      mode,
      exp: Math.floor(Date.now() / 1000) + maxAge,
    }));
    return `${payload}.${signature(payload, secret)}`;
  }

  function verify(token) {
    if (!token || typeof token !== 'string') return null;
    const [payload, supplied, extra] = token.split('.');
    if (!payload || !supplied || extra) return null;
    const expected = signature(payload, secret);
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!parsed.sub || !parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function cookieOptions(clear = false) {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: clear ? 0 : maxAge * 1000,
    };
  }

  return {
    issue,
    verify,
    set(res, user, mode) {
      res.cookie(SESSION_COOKIE, issue(user, mode), cookieOptions());
    },
    clear(res) {
      res.clearCookie(SESSION_COOKIE, cookieOptions(true));
    },
    read(req) {
      const header = req.headers.cookie || '';
      for (const part of header.split(';')) {
        const separator = part.indexOf('=');
        if (separator === -1) continue;
        const name = part.slice(0, separator).trim();
        if (name !== SESSION_COOKIE) continue;
        try {
          return verify(decodeURIComponent(part.slice(separator + 1).trim()));
        } catch {
          return null;
        }
      }
      return null;
    },
  };
}
