import { Router } from 'express';
import Demand from '../models/Demand.js';
import DemandResponse from '../models/DemandResponse.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import { requireDatabase } from '../middleware/database.js';
import { demandPayload, serializeDemand, serializeDemandResponse } from '../utils/demands.js';
import { asyncHandler, escapeRegExp, httpError, objectId, pagination, paginationMeta } from '../utils/http.js';
import { ownResource, serializeId, serializeProduce } from '../utils/serializers.js';
import { createNotification } from '../utils/notifications.js';

const router = Router();
router.use(requireDatabase);

const requireAuth = (req, res, next) => req.app.locals.auth.requireAuth(req, res, next);
const requireRole = (...roles) => (req, res, next) => req.app.locals.auth.requireRole(...roles)(req, res, next);

async function findDemand(id) {
  const demand = await Demand.findById(objectId(id));
  if (!demand) throw httpError(404, 'Demand not found', 'NOT_FOUND');
  return demand;
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  else filter.status = 'Open';
  if (req.query.crop) filter.crop = new RegExp(escapeRegExp(String(req.query.crop).slice(0, 100)), 'i');
  if (req.query.location) filter.location = new RegExp(escapeRegExp(String(req.query.location).slice(0, 100)), 'i');
  if (req.query.mine === 'true') {
    if (!req.user) throw httpError(401, 'Authentication required', 'AUTH_REQUIRED');
    filter.buyer = req.user._id;
    delete filter.status;
  }
  const [demands, total] = await Promise.all([
    Demand.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Demand.countDocuments(filter),
  ]);
  res.json({ success: true, demands: demands.map(serializeDemand), pagination: paginationMeta(total, page, limit) });
}));

router.post('/', requireRole('Consumer', 'Trader'), asyncHandler(async (req, res) => {
  const demand = await Demand.create({ ...demandPayload(req.body), buyer: req.user._id });
  res.status(201).json({ success: true, demand: serializeDemand(demand) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  res.json({ success: true, demand: serializeDemand(demand) });
}));

router.patch('/:id', requireAuth, asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  if (!ownResource(demand, req.user)) throw httpError(403, 'You do not own this demand', 'FORBIDDEN');
  Object.assign(demand, demandPayload(req.body, true));
  await demand.save();
  res.json({ success: true, demand: serializeDemand(demand) });
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  if (!ownResource(demand, req.user)) throw httpError(403, 'You do not own this demand', 'FORBIDDEN');
  await Promise.all([demand.deleteOne(), DemandResponse.deleteMany({ demand: demand._id })]);
  res.json({ success: true, id: serializeId(demand), message: 'Demand deleted' });
}));

router.post('/:id/responses', requireRole('Farmer'), asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  if (demand.status !== 'Open') throw httpError(409, 'Demand is not open for responses', 'DEMAND_CLOSED');
  if (serializeId(demand.buyer) === serializeId(req.user)) throw httpError(409, 'You cannot respond to your own demand', 'SELF_RESPONSE');
  const quantity = Number(req.body?.quantity);
  const proposedRate = Number(req.body?.proposedRate);
  const notes = String(req.body?.notes || '').trim();
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(proposedRate) || proposedRate <= 0 || notes.length > 2000) {
    throw httpError(400, 'Positive quantity and proposedRate are required', 'VALIDATION_ERROR');
  }
  await DemandResponse.init();
  const existingResponse = await DemandResponse.findOne({ demand: demand._id, farmer: req.user._id }).lean();
  if (existingResponse) throw httpError(409, 'Farmer already responded to this demand', 'DUPLICATE_RESPONSE');
  const response = await DemandResponse.create({
    demand: demand._id,
    farmer: req.user._id,
    farmerName: req.user.name,
    quantity,
    proposedRate,
    notes,
  });
  await createNotification({
    user: demand.buyer,
    type: 'demand',
    title: `Supply offer for ${demand.crop}`,
    message: `${req.user.name} offered ${quantity} ${demand.unit} at ₹${proposedRate} / ${demand.unit}.`,
    link: '#/demands',
  });
  res.status(201).json({ success: true, response: serializeDemandResponse(response), demand: serializeDemand(demand) });
}));

router.get('/:id/responses', requireAuth, asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  const buyer = ownResource(demand, req.user);
  const filter = { demand: demand._id };
  if (!buyer) filter.farmer = req.user._id;
  const responses = await DemandResponse.find(filter).sort({ createdAt: -1 }).lean();
  if (!buyer && responses.length === 0) throw httpError(403, 'Not authorized to view responses', 'FORBIDDEN');
  res.json({ success: true, responses: responses.map(serializeDemandResponse) });
}));

router.patch('/:id/responses/:responseId', requireAuth, asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  const response = await DemandResponse.findOne({ _id: objectId(req.params.responseId), demand: demand._id });
  if (!response) throw httpError(404, 'Response not found', 'NOT_FOUND');
  const status = req.body?.status;
  const buyer = ownResource(demand, req.user);
  const farmer = serializeId(response.farmer) === serializeId(req.user);
  if (buyer && !['Accepted', 'Rejected'].includes(status)) throw httpError(400, 'Buyer may accept or reject a response', 'VALIDATION_ERROR');
  if (buyer && status === 'Accepted' && demand.status !== 'Open') throw httpError(409, 'Demand is not open for fulfillment', 'DEMAND_CLOSED');
  if (farmer && status !== 'Withdrawn') throw httpError(400, 'Farmer may withdraw a response', 'VALIDATION_ERROR');
  if (!buyer && !farmer) throw httpError(403, 'Not authorized', 'FORBIDDEN');
  if (response.status !== 'Pending') throw httpError(409, 'Response status is already final', 'INVALID_STATUS_TRANSITION');
  const updatedResponse = await DemandResponse.findOneAndUpdate(
    { _id: response._id, status: 'Pending' },
    { $set: { status } },
    { returnDocument: 'after' },
  );
  if (!updatedResponse) throw httpError(409, 'Response status is already final', 'INVALID_STATUS_TRANSITION');
  response.status = updatedResponse.status;
  if (buyer && status === 'Accepted') {
    const fulfilled = await Demand.findOneAndUpdate(
      { _id: demand._id, status: 'Open' },
      { $set: { status: 'Fulfilled' } },
      { returnDocument: 'after' },
    );
    if (!fulfilled) {
      await DemandResponse.updateOne({ _id: response._id }, { $set: { status: 'Pending' } });
      throw httpError(409, 'Demand was already fulfilled concurrently', 'DEMAND_CLOSED');
    }
    demand.status = fulfilled.status;
    await DemandResponse.updateMany({ demand: demand._id, _id: { $ne: response._id }, status: 'Pending' }, { $set: { status: 'Rejected' } });
  }
  if (buyer) {
    await createNotification({
      user: response.farmer,
      type: 'demand',
      title: `Demand response ${status}`,
      message: `Your supply offer for ${demand.crop} was ${status.toLowerCase()}.`,
      link: '#/demands',
    });
  }
  res.json({ success: true, response: serializeDemandResponse(response), demand: serializeDemand(demand) });
}));

router.get('/:id/matches', requireAuth, asyncHandler(async (req, res) => {
  const demand = await findDemand(req.params.id);
  const crop = new RegExp(escapeRegExp(demand.crop), 'i');
  const [local, wholesale] = await Promise.all([
    Listing.find({ item: crop, availability: 'Available', quantity: { $gt: 0 } }).limit(100).lean(),
    WholesaleLot.find({ crop, availability: 'Available', quantity: { $gt: 0 } }).limit(100).lean(),
  ]);
  const matches = [
    ...local.map((listing) => ({ kind: 'Local', value: listing })),
    ...wholesale.map((lot) => ({ kind: 'Wholesale', value: lot })),
  ].map(({ kind, value }) => {
    const listing = serializeProduce(value, kind);
    let score = 50;
    const matchedOn = ['crop'];
    if (listing.quantity >= demand.quantity) { score += 20; matchedOn.push('quantity'); }
    if (demand.targetRate === null || demand.targetRate === undefined || listing.unitPrice <= demand.targetRate) {
      score += 20;
      matchedOn.push('rate');
    }
    if (listing.location.trim().toLowerCase() === demand.location.trim().toLowerCase()) {
      score += 10;
      matchedOn.push('location');
    }
    const result = {
      type: kind,
      listing,
      score,
      matchedOn,
      criteria: { crop: true, quantity: listing.quantity >= demand.quantity, rate: matchedOn.includes('rate'), location: matchedOn.includes('location') },
    };
    if (kind === 'Wholesale') result.lot = listing;
    return result;
  }).sort((a, b) => b.score - a.score || a.listing.unitPrice - b.listing.unitPrice);
  res.json({ success: true, matches });
}));

export default router;
