function raw(user) {
  return typeof user?.toObject === 'function' ? user.toObject() : user;
}

function id(value) {
  if (!value) return '';
  return String(value._id || value.id || value);
}

export function serializeUser(user) {
  if (!user) return null;
  const value = raw(user);
  return {
    id: id(value),
    _id: id(value),
    firebaseUid: value.firebaseUid || undefined,
    phone: value.phone || '',
    name: value.name || '',
    role: value.role,
    location: value.location || '',
    language: value.language || 'en',
    avatarUrl: value.avatarUrl || '',
    phoneVerified: Boolean(value.phoneVerified),
    whatsappLinked: Boolean(value.whatsappLinked || value.whatsappId),
    source: value.source || 'web',
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function legacyQuantity(value) {
  if (Number.isFinite(value.quantity)) return value.quantity;
  const parsed = Number.parseFloat(String(value.qty || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function serializeProduce(document, kind = 'Local') {
  if (!document) return null;
  const value = raw(document);
  const documentId = id(value);
  const ownerId = id(value.owner || value.farmerId);
  const unitPrice = Number(value.unitPrice ?? value.price ?? 0);
  const quantity = legacyQuantity(value);
  const result = {
    id: documentId,
    _id: documentId,
    item: kind === 'Wholesale' ? value.crop : value.item,
    crop: kind === 'Wholesale' ? value.crop : value.item,
    description: value.description || '',
    quantity,
    initialQuantity: Number(value.initialQuantity ?? quantity),
    unit: value.unit || (kind === 'Wholesale' ? 'Quintal' : 'Kg'),
    unitPrice,
    price: unitPrice,
    qty: value.qty || `${quantity} ${value.unit || ''}`.trim(),
    location: value.location || '',
    imageUrl: value.imageUrl || '',
    availability: value.availability || (quantity > 0 ? 'Available' : 'Sold Out'),
    ownerId,
    owner: ownerId,
    farmerId: ownerId,
    sellerId: ownerId,
    farmerName: value.farmerName || undefined,
    source: value.source || 'web',
    isDemo: Boolean(value.isDemo || value.source === 'demo-seed'),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
  if (kind === 'Wholesale') {
    result.hub = value.hub || '';
    result.harvestDate = value.harvestDate || null;
  }
  return result;
}

export function ownResource(document, user) {
  if (!document || !user) return false;
  const value = raw(document);
  const owner = value.owner || value.farmerId || value.buyer || value.user;
  if (owner) return id(owner) === id(user);
  return Boolean(value.phone && user.phone && value.phone === user.phone);
}

export { id as serializeId };
