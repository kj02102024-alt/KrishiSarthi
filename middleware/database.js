import mongoose from 'mongoose';

export function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, error: 'Database unavailable', code: 'DB_UNAVAILABLE' });
  }
  return next();
}
