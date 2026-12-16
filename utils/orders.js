import { serializeId } from './serializers.js';

export const PAYMENT_LABEL = 'Demo order confirmation — no online payment collected';

export function serializeOrder(document) {
  if (!document) return null;
  const value = typeof document.toObject === 'function' ? document.toObject() : document;
  const id = serializeId(value);
  const quantity = Number(value.quantity ?? Number.parseFloat(value.qty) ?? 0);
  const totalAmount = Number(value.totalAmount ?? value.price ?? 0);
  const unitPrice = Number(value.unitPrice ?? (quantity > 0 ? totalAmount / quantity : value.price ?? 0));
  const timeline = (value.timeline || []).map((entry) => ({
    status: entry.status,
    timestamp: entry.timestamp,
    note: entry.note || '',
  }));
  return {
    id,
    _id: id,
    orderId: value.orderId,
    orderType: value.orderType,
    item: value.item,
    quantity,
    qty: value.qty || `${quantity} ${value.unit || ''}`.trim(),
    unit: value.unit || 'Kg',
    unitPrice,
    totalAmount,
    price: totalAmount,
    deliveryAddress: value.deliveryAddress || '',
    status: value.status,
    statusHistory: timeline,
    timeline,
    listingId: serializeId(value.listing),
    listing: serializeId(value.listing),
    buyerId: serializeId(value.buyer),
    buyer: serializeId(value.buyer),
    sellerId: serializeId(value.seller),
    seller: serializeId(value.seller),
    farmerId: serializeId(value.seller),
    buyerName: value.buyerName || 'Buyer',
    sellerName: value.sellerName || 'Seller',
    payment: {
      mode: 'demo',
      online: false,
      collected: false,
      label: PAYMENT_LABEL,
    },
    paymentLabel: PAYMENT_LABEL,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}
