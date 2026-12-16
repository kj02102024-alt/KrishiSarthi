import { httpError } from './http.js';

const AVAILABILITY = ['Available', 'Sold Out', 'Inactive'];

function text(value, field, { required = false, max = 160 } = {}) {
  if (value === undefined) return undefined;
  const result = String(value || '').trim();
  if ((required && !result) || result.length > max) {
    throw httpError(400, `Invalid ${field}`, 'VALIDATION_ERROR');
  }
  return result;
}

function number(value, field, { allowZero = true } = {}) {
  if (value === undefined) return undefined;
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0 || (!allowZero && result <= 0)) {
    throw httpError(400, `Invalid ${field}`, 'VALIDATION_ERROR');
  }
  return result;
}

function image(value) {
  if (value === undefined) return undefined;
  const result = text(value, 'imageUrl', { max: 500 });
  if (result) {
    try {
      if (!['http:', 'https:'].includes(new URL(result).protocol)) throw new Error();
    } catch {
      throw httpError(400, 'imageUrl must be an HTTP(S) URL', 'VALIDATION_ERROR');
    }
  }
  return result;
}

export function producePayload(body, kind, partial = false) {
  const wholesale = kind === 'Wholesale';
  const nameField = wholesale ? 'crop' : 'item';
  const result = {};
  const name = text(body?.[nameField] ?? (!wholesale ? body?.crop : body?.item), nameField, { required: !partial, max: 120 });
  if (name !== undefined) result[nameField] = name;
  for (const [field, max] of [['description', 2000], ['location', 160]]) {
    const value = text(body?.[field], field, { required: !partial && field === 'location', max });
    if (value !== undefined) result[field] = value;
  }
  if (!partial && result.description === undefined) result.description = '';
  const quantity = number(body?.quantity, 'quantity');
  if (quantity !== undefined) result.quantity = quantity;
  else if (!partial) throw httpError(400, 'Invalid quantity', 'VALIDATION_ERROR');
  const unitPrice = number(body?.unitPrice ?? body?.price, 'unitPrice');
  if (unitPrice !== undefined) {
    result.unitPrice = unitPrice;
    result.price = unitPrice;
  } else if (!partial) throw httpError(400, 'Invalid unitPrice', 'VALIDATION_ERROR');
  if (body?.unit !== undefined || !partial) {
    const unit = text(body?.unit ?? (wholesale ? 'Quintal' : 'Kg'), 'unit', { required: true, max: 24 });
    if (wholesale && unit !== 'Quintal') throw httpError(400, 'Wholesale unit must be Quintal', 'VALIDATION_ERROR');
    result.unit = unit;
  }
  const imageUrl = image(body?.imageUrl);
  if (imageUrl !== undefined) result.imageUrl = imageUrl;
  if (body?.availability !== undefined) {
    if (!AVAILABILITY.includes(body.availability)) throw httpError(400, 'Invalid availability', 'VALIDATION_ERROR');
    result.availability = body.availability;
  }
  if (quantity !== undefined) {
    result.qty = `${quantity} ${result.unit || (wholesale ? 'Quintal' : 'Kg')}`;
    if (!result.availability) result.availability = quantity === 0 ? 'Sold Out' : 'Available';
  }
  if (wholesale) {
    const hub = text(body?.hub, 'hub', { required: !partial, max: 160 });
    if (hub !== undefined) result.hub = hub;
    if (body?.harvestDate !== undefined) {
      if (body.harvestDate === '' || body.harvestDate === null) result.harvestDate = null;
      else {
        const date = new Date(body.harvestDate);
        if (Number.isNaN(date.getTime())) throw httpError(400, 'Invalid harvestDate', 'VALIDATION_ERROR');
        result.harvestDate = date;
      }
    }
  }
  return result;
}
