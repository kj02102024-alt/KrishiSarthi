import crypto from 'node:crypto';
import { Router } from 'express';
import User from '../models/User.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import Demand from '../models/Demand.js';
import Order from '../models/Order.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';
import WhatsAppLinkCode from '../models/WhatsAppLinkCode.js';
import { requireDatabase } from '../middleware/database.js';
import { asyncHandler, httpError } from '../utils/http.js';
import { serializeUser, serializeProduce } from '../utils/serializers.js';
import { serializeDemand } from '../utils/demands.js';
import { serializeOrder } from '../utils/orders.js';
import { serializeParticipant } from '../utils/logistics.js';

const router = Router();
const LANGUAGES = ['en', 'hi', 'pb', 'mr', 'gu', 'bn', 'te', 'ta', 'kn'];
router.use(requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next));

router.get('/me', (req, res) => res.json({ success: true, user: serializeUser(req.user) }));

router.patch('/me', asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (name.length < 2 || name.length > 80) throw httpError(400, 'Name must contain 2–80 characters', 'VALIDATION_ERROR');
    updates.name = name;
  }
  if (req.body.location !== undefined) {
    const location = String(req.body.location).trim();
    if (location.length > 160) throw httpError(400, 'Location is too long', 'VALIDATION_ERROR');
    updates.location = location;
  }
  if (req.body.language !== undefined) {
    if (!LANGUAGES.includes(req.body.language)) throw httpError(400, 'Unsupported language', 'VALIDATION_ERROR');
    updates.language = req.body.language;
  }
  if (req.body.avatarUrl !== undefined) {
    const avatarUrl = String(req.body.avatarUrl).trim();
    const isValidLocalAsset = /^\/assets\/[a-zA-Z0-9._/-]+$/.test(avatarUrl) && !avatarUrl.includes('..');
    if (avatarUrl && !isValidLocalAsset && !/^https:\/\/[^\s]+$/i.test(avatarUrl)) {
      throw httpError(400, 'Avatar must be a valid HTTPS URL or /assets/ path', 'VALIDATION_ERROR');
    }
    if (avatarUrl.length > 500) throw httpError(400, 'Avatar URL is too long', 'VALIDATION_ERROR');
    updates.avatarUrl = avatarUrl;
  }
  const user = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { returnDocument: 'after', runValidators: true });
  res.json({ success: true, user: serializeUser(user) });
}));

router.get('/me/activity', asyncHandler(async (req, res) => {
  const [localListings, wholesaleLots, demands, orders, participants] = await Promise.all([
    Listing.find({ $or: [{ owner: req.user._id }, { farmerId: req.user._id }] }).sort({ createdAt: -1 }).limit(50).lean(),
    WholesaleLot.find({ $or: [{ owner: req.user._id }, { farmerId: req.user._id }] }).sort({ createdAt: -1 }).limit(50).lean(),
    Demand.find({ buyer: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
    Order.find({ $or: [{ buyer: req.user._id }, { seller: req.user._id }] }).sort({ createdAt: -1 }).limit(50).lean(),
    LogisticsParticipant.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  res.json({
    success: true,
    localListings: localListings.map(item => serializeProduce(item, 'Local')),
    wholesaleLots: wholesaleLots.map(item => serializeProduce(item, 'Wholesale')),
    demands: demands.map(serializeDemand),
    orders: orders.map(serializeOrder),
    participants: participants.map(serializeParticipant),
  });
}));

// Generate a short-lived single-use code to link this web account with WhatsApp.
router.post('/me/whatsapp-link', asyncHandler(async (req, res) => {
  await WhatsAppLinkCode.deleteMany({ user: req.user._id, used: false });
  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await WhatsAppLinkCode.create({
    codeHash,
    user: req.user._id,
    expiryAt: expiresAt,
    used: false,
  });
  res.status(201).json({
    success: true,
    code,
    instruction: `Send "LINK ${code}" to the KrishiSarthi WhatsApp number within 10 minutes.`,
    expiresAt,
    whatsappConfigured: Boolean(req.app.locals.env.WHATSAPP_TOKEN && req.app.locals.env.WHATSAPP_PHONE_NUMBER_ID),
  });
}));

export default router;
