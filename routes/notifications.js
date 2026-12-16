import { Router } from 'express';
import Notification from '../models/Notification.js';
import { requireDatabase } from '../middleware/database.js';
import { asyncHandler, httpError, objectId, pagination, paginationMeta } from '../utils/http.js';

const router = Router();
router.use(requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next));

function serialize(notification) {
  const value = typeof notification.toObject === 'function' ? notification.toObject() : notification;
  return { id: String(value._id), _id: String(value._id), type: value.type, title: value.title, message: value.message, link: value.link || '', read: Boolean(value.read), readAt: value.readAt, createdAt: value.createdAt, updatedAt: value.updatedAt };
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.read = false;
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  res.json({ success: true, notifications: notifications.map(serialize), unreadCount, pagination: paginationMeta(total, page, limit) });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: objectId(req.params.id), user: req.user._id },
    { $set: { read: true, readAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!notification) throw httpError(404, 'Notification not found', 'NOT_FOUND');
  res.json({ success: true, notification: serialize(notification) });
}));

export default router;
