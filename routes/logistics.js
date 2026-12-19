import crypto from 'node:crypto';
import { Router } from 'express';
import LogisticsBatch from '../models/LogisticsBatch.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';
import User from '../models/User.js';
import { requireDatabase } from '../middleware/database.js';
import { asyncHandler, escapeRegExp, httpError, objectId, pagination, paginationMeta } from '../utils/http.js';
import { serializeBatch, serializeParticipant } from '../utils/logistics.js';
import { ownResource, serializeId } from '../utils/serializers.js';
import { createNotification } from '../utils/notifications.js';
import { sendRouteStatusUpdate } from '../services/whatsappService.js';

const router = Router();
router.use(requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next));
const requireRole = (...roles) => (req, res, next) => req.app.locals.auth.requireRole(...roles)(req, res, next);
const TRANSITIONS = {
  Scheduled: ['Loading Cargo', 'Cancelled'],
  'Loading Cargo': ['In Transit', 'Cancelled'],
  'In Transit': ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

function text(value, field, required = true, max = 160) {
  const result = String(value || '').trim();
  if ((required && !result) || result.length > max) throw httpError(400, `Invalid ${field}`, 'VALIDATION_ERROR');
  return result;
}

function positive(value, field, allowZero = false) {
  const result = Number(value);
  if (!Number.isFinite(result) || (allowZero ? result < 0 : result <= 0)) {
    throw httpError(400, `Invalid ${field}`, 'VALIDATION_ERROR');
  }
  return result;
}

async function findBatch(id) {
  const conditions = [{ batchId: id }];
  if (/^[0-9a-fA-F]{24}$/.test(id)) conditions.unshift({ _id: id });
  const batch = await LogisticsBatch.findOne({ $or: conditions });
  if (!batch) throw httpError(404, 'Logistics batch not found', 'NOT_FOUND');
  return batch;
}

router.get('/batches', asyncHandler(async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.origin) filter.origin = new RegExp(escapeRegExp(String(req.query.origin).slice(0, 100)), 'i');
  if (req.query.destination) filter.destination = new RegExp(escapeRegExp(String(req.query.destination).slice(0, 100)), 'i');
  const [batches, total] = await Promise.all([
    LogisticsBatch.find(filter).sort({ schedule: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    LogisticsBatch.countDocuments(filter),
  ]);
  res.json({ success: true,      batches: batches.map(document => ({ ...serializeBatch(document), contact: '' })), pagination: paginationMeta(total, page, limit) });
}));

router.post('/batches', requireRole('Farmer', 'Trader'), asyncHandler(async (req, res) => {
  const origin = text(req.body?.origin, 'origin');
  const destination = text(req.body?.destination, 'destination');
  const schedule = new Date(req.body?.schedule);
  if (Number.isNaN(schedule.getTime())) throw httpError(400, 'Invalid schedule', 'VALIDATION_ERROR');
  const estimatedArrival = req.body?.estimatedArrival ? new Date(req.body.estimatedArrival) : null;
  if (estimatedArrival && Number.isNaN(estimatedArrival.getTime())) throw httpError(400, 'Invalid estimated arrival', 'VALIDATION_ERROR');
  const comparisonCost = req.body?.comparisonCost === undefined || req.body?.comparisonCost === null || req.body?.comparisonCost === ''
    ? null : positive(req.body.comparisonCost, 'comparisonCost', true);
  const batch = await LogisticsBatch.create({
    batchId: `LOG-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    owner: req.user._id,
    origin,
    destination,
    route: `${origin} → ${destination}`,
    vehicleType: text(req.body?.vehicleType || 'Shared Farm Carrier', 'vehicleType', true, 120),
    carrier: text(req.body?.carrier, 'carrier'),
    contact: text(req.body?.contact || '', 'contact', false, 80),
    capacity: positive(req.body?.capacity, 'capacity'),
    cost: req.body?.cost === undefined ? 0 : positive(req.body.cost, 'cost', true),
    comparisonCost,
    schedule,
    estimatedArrival,
    status: 'Scheduled',
    statusHistory: [{ status: 'Scheduled', note: 'Batch created' }],
  });
  res.status(201).json({ success: true, batch: serializeBatch(batch) });
}));

router.get('/batches/:id', asyncHandler(async (req, res) => {
  const batch = await findBatch(req.params.id);
  const participants = await LogisticsParticipant.find({ batch: batch._id, status: 'Joined' }).sort({ createdAt: 1 }).lean();
  const serializedBatch = serializeBatch(batch);
  if (!req.user) serializedBatch.contact = '';
  res.json({ success: true, batch: serializedBatch, participants: participants.map(serializeParticipant) });
}));

router.post('/batches/:id/join', requireRole('Farmer'), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const batchIdentity = await findBatch(id);
  const quantity = positive(req.body?.quantity, 'quantity');
  const crop = text(req.body?.crop, 'crop', true, 120);
  await LogisticsParticipant.init();
  const existingParticipant = await LogisticsParticipant.findOne({ batch: batchIdentity._id, user: req.user._id });
  if (existingParticipant?.status === 'Joined') {
    throw httpError(409, 'User already joined this batch', 'DUPLICATE_PARTICIPATION');
  }
  const batch = await LogisticsBatch.findOneAndUpdate(
    {
      _id: batchIdentity._id,
      status: 'Scheduled',
      $expr: { $lte: [{ $add: [{ $ifNull: ['$pooledQuantity', 0] }, quantity] }, '$capacity'] },
    },
    { $inc: { pooledQuantity: quantity }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!batch) {
    const current = await LogisticsBatch.findById(batchIdentity._id).lean();
    if (!current) throw httpError(404, 'Logistics batch not found', 'NOT_FOUND');
    if (current.status !== 'Scheduled') throw httpError(409, 'Batch is not open for joining', 'BATCH_NOT_OPEN');
    throw httpError(409, 'Insufficient batch capacity', 'CAPACITY_FULL');
  }
  try {
    const details = {
      crop,
      quantity,
      userName: req.user.name,
      unit: 'Quintal',
      status: 'Joined',
      updatedAt: new Date(),
    };
    const history = { status: 'Joined', note: 'Capacity reserved', timestamp: new Date() };
    let participant;
    if (existingParticipant) {
      participant = await LogisticsParticipant.findOneAndUpdate(
        { _id: existingParticipant._id, status: 'Cancelled' },
        { $set: details, $push: { statusHistory: history } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!participant) throw httpError(409, 'User already joined this batch', 'DUPLICATE_PARTICIPATION');
    } else {
      participant = await LogisticsParticipant.create({
        ...details,
        bookingId: `BOOK-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        batch: batch._id,
        user: req.user._id,
        statusHistory: [history],
      });
    }
    return res.status(201).json({
      success: true,
      participant: serializeParticipant(participant),
      batch: serializeBatch(batch),
    });
  } catch (error) {
    await LogisticsBatch.updateOne(
      { _id: batch._id, pooledQuantity: { $gte: quantity } },
      { $inc: { pooledQuantity: -quantity }, $set: { updatedAt: new Date() } },
    );
    if (error.code === 11000) throw httpError(409, 'User already joined this batch', 'DUPLICATE_PARTICIPATION');
    throw error;
  }
}));

async function transitionBatchStatus(batch, user, status, rawNote) {
  if (!ownResource(batch, user)) throw httpError(403, 'Only the batch owner can update status', 'FORBIDDEN');
  const note = String(rawNote || '').trim();
  if (!Object.hasOwn(TRANSITIONS, status)) throw httpError(400, 'Invalid batch status', 'VALIDATION_ERROR');
  if (!TRANSITIONS[batch.status].includes(status)) {
    throw httpError(409, `Cannot change ${batch.status} to ${status}`, 'INVALID_STATUS_TRANSITION');
  }
  let joinedParticipants = await LogisticsParticipant.find({ batch: batch._id, status: 'Joined' }).select('user').lean();
  const updated = await LogisticsBatch.findOneAndUpdate(
    { _id: batch._id, status: batch.status },
    {
      $set: { status, ...(status === 'Cancelled' ? { pooledQuantity: 0 } : {}) },
      $push: { statusHistory: { status, note: note || `Batch updated to ${status}`, timestamp: new Date() } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) throw httpError(409, 'Batch status changed concurrently', 'STATUS_CONFLICT');
  if (status === 'Cancelled') {
    await LogisticsParticipant.updateMany(
      { batch: batch._id, status: 'Joined' },
      { $set: { status: 'Cancelled' }, $push: { statusHistory: { status: 'Cancelled', note: 'Batch cancelled', timestamp: new Date() } } },
    );
  }
  if (joinedParticipants.length) {
    const userIds = joinedParticipants.map((entry) => entry.user);
    await Promise.all(userIds.map((userId) => createNotification({
      user: userId,
      type: 'logistics',
      title: `Route ${batch.route} · ${status}`,
      message: note || (status === 'Cancelled' ? 'The logistics batch owner cancelled this route.' : `Route status updated to ${status}.`),
      link: '#/logistics',
    })));
    // Best-effort WhatsApp updates to joined participants.
    User.find({ _id: { $in: userIds } }).select('phone whatsappId').lean().then((users) => {
      for (const participantUser of users) {
        const target = participantUser.whatsappId || participantUser.phone;
        if (target) sendRouteStatusUpdate(target, updated, note).catch(() => {});
      }
    }).catch(() => {});
  }
  return updated;
}

router.patch('/batches/:id/status', asyncHandler(async (req, res) => {
  const batch = await findBatch(req.params.id);
  const updated = await transitionBatchStatus(batch, req.user, req.body?.status, req.body?.note);
  res.json({ success: true, batch: serializeBatch(updated) });
}));

router.delete('/batches/:id', asyncHandler(async (req, res) => {
  const batch = await findBatch(req.params.id);
  const updated = await transitionBatchStatus(batch, req.user, 'Cancelled', req.body?.note || 'Cancelled by route owner');
  res.json({ success: true, batch: serializeBatch(updated) });
}));

router.get('/participations/mine', asyncHandler(async (req, res) => {
  const participants = await LogisticsParticipant.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  const serialized = participants.map(serializeParticipant);
  res.json({ success: true, participants: serialized, participations: serialized });
}));

router.delete('/participants/:id', asyncHandler(async (req, res) => {
  const original = await LogisticsParticipant.findById(objectId(req.params.id));
  if (!original) throw httpError(404, 'Participant not found', 'NOT_FOUND');
  if (serializeId(original.user) !== serializeId(req.user)) throw httpError(403, 'Only the participant can cancel this booking', 'FORBIDDEN');
  const parentBatch = await LogisticsBatch.findById(original.batch).select('status').lean();
  if (!parentBatch || !['Scheduled', 'Loading Cargo'].includes(parentBatch.status)) {
    throw httpError(409, 'Cannot cancel participation after the route has departed or closed', 'BATCH_NOT_CANCELLABLE');
  }
  const participant = await LogisticsParticipant.findOneAndUpdate(
    { _id: original._id, user: req.user._id, status: 'Joined' },
    {
      $set: { status: 'Cancelled' },
      $push: { statusHistory: { status: 'Cancelled', note: 'Participant cancelled; capacity restored', timestamp: new Date() } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!participant) throw httpError(409, 'Participant booking is already cancelled', 'INVALID_STATUS_TRANSITION');
  const batch = await LogisticsBatch.findOneAndUpdate(
    { _id: participant.batch, pooledQuantity: { $gte: participant.quantity } },
    { $inc: { pooledQuantity: -participant.quantity }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!batch) {
    await LogisticsParticipant.updateOne({ _id: participant._id }, { $set: { status: 'Joined' } });
    throw httpError(409, 'Capacity could not be restored safely', 'CAPACITY_RESTORE_FAILED');
  }
  res.json({ success: true, participant: serializeParticipant(participant), batch: serializeBatch(batch) });
}));

export default router;
