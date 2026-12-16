import mongoose from 'mongoose';
import User from '../models/User.js';

export function createAuthMiddleware(sessionManager) {
  async function optionalAuth(req, res, next) {
    try {
      const session = sessionManager.read(req);
      if (!session) {
        req.user = null;
        req.authMode = null;
        return next();
      }
      if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ success: false, error: 'Database unavailable', code: 'DB_UNAVAILABLE' });
      }
      const user = await User.findById(session.sub);
      if (!user) {
        sessionManager.clear(res);
        req.user = null;
        req.authMode = null;
        return next();
      }
      req.user = user;
      req.authMode = session.mode;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ success: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    return next();
  }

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

  return { optionalAuth, requireAuth, requireRole };
}
