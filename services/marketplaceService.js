import { Router } from 'express';
import { asyncHandler, escapeRegExp, httpError, objectId, pagination, paginationMeta } from '../utils/http.js';
import { requireDatabase } from '../middleware/database.js';
import { producePayload } from '../utils/marketplace.js';
import { ownResource, serializeProduce } from '../utils/serializers.js';

export function createMarketplaceRouter({ model, kind, createRoles, legacy = false }) {
  const router = Router();
  const singular = kind === 'Wholesale' ? 'lot' : 'listing';
  const plural = kind === 'Wholesale' ? 'lots' : 'listings';
  const nameField = kind === 'Wholesale' ? 'crop' : 'item';

  router.get('/', requireDatabase, asyncHandler(async (req, res) => {
    const { page, limit, skip } = pagination(req.query);
    const filter = {};
    if (req.query.availability) {
      if (!['Available', 'Sold Out', 'Inactive'].includes(req.query.availability)) {
        throw httpError(400, 'Invalid availability', 'VALIDATION_ERROR');
      }
      filter.availability = req.query.availability;
    } else {
      filter.availability = 'Available';
    }
    const or = [];
    if (req.query.search) {
      const regex = new RegExp(escapeRegExp(String(req.query.search).slice(0, 100)), 'i');
      or.push({ [nameField]: regex }, { description: regex }, { location: regex });
    }
    if (req.query.crop || req.query.item) {
      or.push({ [nameField]: new RegExp(escapeRegExp(String(req.query.crop || req.query.item).slice(0, 100)), 'i') });
    }
    if (or.length) filter.$or = or;
    if (req.query.location) filter.location = new RegExp(escapeRegExp(String(req.query.location).slice(0, 100)), 'i');
    if (kind === 'Wholesale' && req.query.hub) filter.hub = new RegExp(escapeRegExp(String(req.query.hub).slice(0, 100)), 'i');
    if (req.query.minPrice !== undefined || req.query.maxPrice !== undefined) {
      filter.unitPrice = {};
      if (req.query.minPrice !== undefined) {
        const min = Number(req.query.minPrice);
        if (!Number.isFinite(min) || min < 0) throw httpError(400, 'Invalid minPrice', 'VALIDATION_ERROR');
        filter.unitPrice.$gte = min;
      }
      if (req.query.maxPrice !== undefined) {
        const max = Number(req.query.maxPrice);
        if (!Number.isFinite(max) || max < 0) throw httpError(400, 'Invalid maxPrice', 'VALIDATION_ERROR');
        filter.unitPrice.$lte = max;
      }
    }
    const sorts = {
      price_asc: { unitPrice: 1, createdAt: -1 },
      price_desc: { unitPrice: -1, createdAt: -1 },
      quantity_desc: { quantity: -1, createdAt: -1 },
      oldest: { createdAt: 1 },
      newest: { createdAt: -1 },
    };
    const sort = sorts[req.query.sort] || sorts.newest;
    const [documents, total] = await Promise.all([
      model.find(filter).sort(sort).skip(skip).limit(legacy ? Math.min(limit, 200) : limit).lean(),
      model.countDocuments(filter),
    ]);
    const response = {
      success: true,
      [plural]: documents.map((document) => serializeProduce(document, kind)),
      pagination: paginationMeta(total, page, limit),
    };
    res.json(response);
  }));

  router.get('/:id', requireDatabase, asyncHandler(async (req, res) => {
    const document = await model.findById(objectId(req.params.id)).lean();
    if (!document) throw httpError(404, `${singular === 'lot' ? 'Lot' : 'Listing'} not found`, 'NOT_FOUND');
    res.json({ success: true, [singular]: serializeProduce(document, kind) });
  }));

  router.post('/', requireDatabase, ...createRoles.map(() => (req, res, next) => next()), asyncHandler(async (req, res, next) => {
    const roles = req.app.locals.auth.requireRole(...createRoles);
    return roles(req, res, next);
  }), asyncHandler(async (req, res) => {
    const payload = producePayload(req.body, kind);
    const document = await model.create({
      ...payload,
      initialQuantity: payload.quantity,
      owner: req.user._id,
      farmerId: req.user._id,
      farmerName: req.user.name,
      source: 'web',
    });
    res.status(201).json({ success: true, [singular]: serializeProduce(document, kind) });
  }));

  const update = asyncHandler(async (req, res) => {
    const document = await model.findById(objectId(req.params.id));
    if (!document) throw httpError(404, 'Resource not found', 'NOT_FOUND');
    if (!ownResource(document, req.user)) throw httpError(403, 'You do not own this resource', 'FORBIDDEN');
    const payload = producePayload(req.body, kind, true);
    Object.assign(document, payload);
    await document.save();
    res.json({ success: true, [singular]: serializeProduce(document, kind) });
  });

  router.patch('/:id', requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next), update);
  router.put('/:id', requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next), update);
  router.delete('/:id', requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next), asyncHandler(async (req, res) => {
    const document = await model.findById(objectId(req.params.id));
    if (!document) throw httpError(404, 'Resource not found', 'NOT_FOUND');
    if (!ownResource(document, req.user)) throw httpError(403, 'You do not own this resource', 'FORBIDDEN');
    await document.deleteOne();
    res.json({ success: true, id: req.params.id, message: 'Resource deleted' });
  }));

  return router;
}
