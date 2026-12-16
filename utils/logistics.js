import { serializeId } from './serializers.js';

function raw(document) {
  return typeof document?.toObject === 'function' ? document.toObject() : document;
}

export function serializeBatch(document) {
  const value = raw(document);
  if (!value) return null;
  const id = serializeId(value);
  const capacity = Number(value.capacity);
  const pooledQuantity = Number(value.pooledQuantity || 0);
  return {
    id,
    _id: id,
    batchId: value.batchId,
    origin: value.origin,
    destination: value.destination,
    route: value.route,
    vehicleType: value.vehicleType,
    carrier: value.carrier,
    contact: value.contact || '',
    capacity,
    pooledQuantity,
    filled: pooledQuantity,
    remainingCapacity: Math.max(0, capacity - pooledQuantity),
    cost: Number(value.cost || 0),
    comparisonCost: value.comparisonCost === null || value.comparisonCost === undefined ? null : Number(value.comparisonCost),
    schedule: value.schedule,
    estimatedArrival: value.estimatedArrival || null,
    costPerQuintal: Number(value.cost || 0),
    status: value.status,
    statusHistory: value.statusHistory || [],
    ownerId: serializeId(value.owner),
    owner: serializeId(value.owner),
    isDemo: Boolean(value.isDemo || value.source === 'demo-seed'),
    source: value.source || 'web',
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function serializeParticipant(document) {
  const value = raw(document);
  if (!value) return null;
  const id = serializeId(value);
  return {
    id,
    _id: id,
    bookingId: value.bookingId,
    batchId: serializeId(value.batch),
    batch: serializeId(value.batch),
    userId: serializeId(value.user),
    user: serializeId(value.user),
    farmerId: serializeId(value.user),
    userName: value.userName || 'Farmer',
    crop: value.crop,
    quantity: Number(value.quantity),
    unit: value.unit || 'Quintal',
    status: value.status,
    statusHistory: value.statusHistory || [],
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}
