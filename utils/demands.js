import { httpError } from './http.js';
import { serializeId } from './serializers.js';

function raw(document) {
  return typeof document?.toObject === 'function' ? document.toObject() : document;
}

export function serializeDemand(document) {
  const value = raw(document);
  if (!value) return null;
  const demandId = serializeId(value);
  return {
    id: demandId,
    _id: demandId,
    crop: value.crop,
    quantity: Number(value.quantity),
    unit: value.unit,
    targetRate: value.targetRate === null || value.targetRate === undefined ? null : Number(value.targetRate),
    expectedRate: value.targetRate === null || value.targetRate === undefined ? null : Number(value.targetRate),
    location: value.location,
    deliveryDate: value.deliveryDate || null,
    notes: value.notes || '',
    status: value.status,
    isDemo: Boolean(value.isDemo),
    buyerId: serializeId(value.buyer),
    buyer: serializeId(value.buyer),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function serializeDemandResponse(document) {
  const value = raw(document);
  if (!value) return null;
  const responseId = serializeId(value);
  return {
    id: responseId,
    _id: responseId,
    demandId: serializeId(value.demand),
    demand: serializeId(value.demand),
    farmerId: serializeId(value.farmer),
    farmer: serializeId(value.farmer),
    farmerName: value.farmerName || 'Farmer',
    quantity: Number(value.quantity),
    proposedRate: Number(value.proposedRate),
    notes: value.notes || '',
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function requiredText(value, field, required, max = 160) {
  if (value === undefined) {
    if (required) throw httpError(400, `${field} is required`, 'VALIDATION_ERROR');
    return undefined;
  }
  const result = String(value || '').trim();
  if ((required && !result) || result.length > max) throw httpError(400, `Invalid ${field}`, 'VALIDATION_ERROR');
  return result;
}

export function demandPayload(body, partial = false) {
  const result = {};
  const crop = requiredText(body?.crop, 'crop', !partial, 120);
  if (crop !== undefined) result.crop = crop;
  const location = requiredText(body?.location, 'location', !partial);
  if (location !== undefined) result.location = location;
  const notes = requiredText(body?.notes, 'notes', false, 2000);
  if (notes !== undefined) result.notes = notes;
  if (!partial && result.notes === undefined) result.notes = '';
  if (body?.unit !== undefined || !partial) result.unit = requiredText(body?.unit ?? 'Quintal', 'unit', true, 24);
  if (body?.quantity !== undefined) {
    const quantity = Number(body.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw httpError(400, 'Quantity must be greater than zero', 'VALIDATION_ERROR');
    result.quantity = quantity;
  } else if (!partial) throw httpError(400, 'Quantity is required', 'VALIDATION_ERROR');
  const suppliedRate = body?.targetRate ?? body?.expectedRate ?? body?.price;
  if (suppliedRate !== undefined) {
    const rate = Number(suppliedRate);
    if (!Number.isFinite(rate) || rate < 0) throw httpError(400, 'Invalid targetRate', 'VALIDATION_ERROR');
    result.targetRate = rate;
  }
  if (body?.deliveryDate !== undefined) {
    if (!body.deliveryDate) result.deliveryDate = null;
    else {
      const date = new Date(body.deliveryDate);
      if (Number.isNaN(date.getTime())) throw httpError(400, 'Invalid deliveryDate', 'VALIDATION_ERROR');
      result.deliveryDate = date;
    }
  }
  if (body?.status !== undefined) {
    if (!['Open', 'Fulfilled', 'Closed', 'Cancelled'].includes(body.status)) throw httpError(400, 'Invalid status', 'VALIDATION_ERROR');
    result.status = body.status;
  }
  return result;
}
