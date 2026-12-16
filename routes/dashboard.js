import { Router } from 'express';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import Demand from '../models/Demand.js';
import Order from '../models/Order.js';
import LogisticsBatch from '../models/LogisticsBatch.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';
import { requireDatabase } from '../middleware/database.js';
import { asyncHandler } from '../utils/http.js';
import { serializeOrder } from '../utils/orders.js';

const router = Router();
router.use(requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next));

router.get('/', asyncHandler(async (req, res) => {
  const ownOrders = { $or: [{ buyer: req.user._id }, { seller: req.user._id }] };
  const [localListings, wholesaleLots, activeRoutes, openDemands, recentOrders, ownListings, ownDemands, ownParticipants] = await Promise.all([
    Listing.countDocuments({ availability: 'Available' }),
    WholesaleLot.countDocuments({ availability: 'Available' }),
    LogisticsBatch.countDocuments({ status: { $nin: ['Delivered', 'Cancelled'] } }),
    Demand.countDocuments({ status: 'Open' }),
    Order.find(ownOrders).sort({ createdAt: -1 }).limit(5).lean(),
    Listing.find({ $or: [{ owner: req.user._id }, { farmerId: req.user._id }] }).sort({ createdAt: -1 }).limit(3).lean(),
    Demand.find({ buyer: req.user._id }).sort({ createdAt: -1 }).limit(3).lean(),
    LogisticsParticipant.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(3).lean(),
  ]);
  const activities = [
    ...ownListings.map(item => ({ type: 'listing', title: `Produce listing: ${item.item}`, detail: `${item.location} · ${item.availability}`, link: '#/localmarket', createdAt: item.createdAt })),
    ...ownDemands.map(item => ({ type: 'demand', title: `Buyer demand: ${item.crop}`, detail: `${item.quantity} ${item.unit} · ${item.status}`, link: '#/demands', createdAt: item.createdAt })),
    ...ownParticipants.map(item => ({ type: 'logistics', title: `Freight participation: ${item.crop}`, detail: `${item.quantity} ${item.unit} · ${item.status}`, link: '#/logistics', createdAt: item.createdAt })),
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 8);
  res.json({
    success: true,
    summary: { localListings, wholesaleLots, activeRoutes, openDemands },
    recentOrders: recentOrders.map(serializeOrder),
    activities,
  });
}));

export default router;
