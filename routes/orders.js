import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import Order from '../models/Order.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import User from '../models/User.js';
import { requireDatabase } from '../middleware/database.js';
import { asyncHandler, httpError, objectId, pagination, paginationMeta } from '../utils/http.js';
import { PAYMENT_LABEL, serializeOrder } from '../utils/orders.js';
import { serializeId } from '../utils/serializers.js';
import { createNotification } from '../utils/notifications.js';
import { sendOrderConfirmation, sendOrderStatusUpdate } from '../services/whatsappService.js';

const router = Router();
router.use(requireDatabase, (req, res, next) => req.app.locals.auth.requireAuth(req, res, next));

const MODELS = { Local: Listing, Wholesale: WholesaleLot };
const MODEL_NAMES = { Local: 'Listing', Wholesale: 'WholesaleLot' };
const TRANSITIONS = {
  'Order Placed': ['Confirmed', 'Dispatched', 'Cancelled'],
  Confirmed: ['Dispatched', 'Cancelled'],
  Dispatched: ['In Transit'],
  'In Transit': ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

function money(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function findOrder(id) {
  const conditions = [{ orderId: id }];
  if (mongoose.isValidObjectId(id)) conditions.unshift({ _id: id });
  const order = await Order.findOne({ $or: conditions });
  if (!order) throw httpError(404, 'Order not found', 'NOT_FOUND');
  return order;
}

function participant(order, user) {
  return {
    buyer: serializeId(order.buyer) === serializeId(user),
    seller: serializeId(order.seller) === serializeId(user),
  };
}

function requireParticipant(order, user) {
  const access = participant(order, user);
  if (!access.buyer && !access.seller) throw httpError(403, 'Not authorized to access this order', 'FORBIDDEN');
  return access;
}

router.post('/', asyncHandler(async (req, res) => {
  const { listingId, deliveryAddress = '' } = req.body || {};
  const orderType = req.body?.orderType || 'Local';
  const quantity = Number(req.body?.quantity);
  if (!['Local', 'Wholesale'].includes(orderType)) throw httpError(400, 'orderType must be Local or Wholesale', 'VALIDATION_ERROR');
  if (!Number.isFinite(quantity) || quantity <= 0) throw httpError(400, 'Quantity must be greater than zero', 'VALIDATION_ERROR');
  if (String(deliveryAddress).length > 500) throw httpError(400, 'Invalid deliveryAddress', 'VALIDATION_ERROR');
  objectId(listingId);
  const Model = MODELS[orderType];
  const initial = await Model.findById(listingId).lean();
  if (!initial) throw httpError(404, 'Referenced listing not found', 'NOT_FOUND');
  const sellerId = serializeId(initial.owner || initial.farmerId);
  if (!sellerId) throw httpError(409, 'Listing has no verified seller; run the legacy migration', 'INVALID_LISTING');
  if (sellerId === serializeId(req.user)) throw httpError(409, 'You cannot purchase your own listing', 'SELF_PURCHASE');
  if (!Number.isFinite(initial.unitPrice) && initial.source === 'whatsapp') throw httpError(409, 'The seller must confirm this legacy listing unit price before orders are enabled', 'PRICE_REVIEW_REQUIRED');
  const unitPrice = Number(initial.unitPrice ?? initial.price);
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(Number(initial.quantity))) {
    throw httpError(409, 'Listing quantity or price requires migration', 'INVALID_LISTING');
  }
  if (initial.availability !== 'Available' || Number(initial.quantity) < quantity) {
    throw httpError(409, 'Insufficient listing availability', 'INSUFFICIENT_AVAILABILITY');
  }
  const seller = await User.findById(sellerId).select('name phone').lean();
  if (!seller) throw httpError(409, 'Listing seller no longer exists', 'INVALID_LISTING');
  const stockFilter = {
    _id: listingId,
    availability: 'Available',
    quantity: { $gte: quantity },
    unitPrice,
  };
  if (initial.owner) stockFilter.owner = sellerId;
  else stockFilter.farmerId = sellerId;
  const reserved = await Model.findOneAndUpdate(
    stockFilter,
    [{
      $set: {
        quantity: { $subtract: ['$quantity', quantity] },
        availability: {
          $cond: [{ $lte: [{ $subtract: ['$quantity', quantity] }, 0] }, 'Sold Out', 'Available'],
        },
        updatedAt: '$$NOW',
      },
    }],
    { returnDocument: 'after', updatePipeline: true },
  );
  if (!reserved) throw httpError(409, 'Insufficient listing availability', 'INSUFFICIENT_AVAILABILITY');

  const totalAmount = money(Number(reserved.unitPrice ?? reserved.price) * quantity);
  const unit = reserved.unit || (orderType === 'Wholesale' ? 'Quintal' : 'Kg');
  const item = orderType === 'Wholesale' ? reserved.crop : reserved.item;
  try {
    const order = await Order.create({
      orderId: `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      buyer: req.user._id,
      seller: sellerId,
      listing: reserved._id,
      listingModel: MODEL_NAMES[orderType],
      buyerPhone: req.user.phone || '',
      buyerName: req.user.name,
      sellerPhone: seller.phone || reserved.phone || '',
      sellerName: seller.name || reserved.farmerName || 'Seller',
      item,
      quantity,
      qty: `${quantity} ${unit}`,
      unit,
      unitPrice: Number(reserved.unitPrice ?? reserved.price),
      totalAmount,
      price: totalAmount,
      deliveryAddress: String(deliveryAddress).trim(),
      orderType,
      status: 'Order Placed',
      paymentLabel: PAYMENT_LABEL,
      timeline: [{ status: 'Order Placed', note: PAYMENT_LABEL }],
    });
    await createNotification({
      user: sellerId,
      type: 'order',
      title: `New order ${order.orderId}`,
      message: `${req.user.name} placed a ${orderType.toLowerCase()} order for ${order.item} (${order.qty}).`,
      link: '#/orders',
    });
    // Best-effort real WhatsApp notification (never blocks or fakes delivery).
    sendOrderConfirmation(order).catch((err) => {
      console.warn('[Orders] WhatsApp confirmation notification skipped:', err.message);
    });
    return res.status(201).json({ success: true, order: serializeOrder(order) });
  } catch (error) {
    try {
      await Model.updateOne({ _id: reserved._id }, [{
        $set: {
          quantity: { $add: ['$quantity', quantity] },
          availability: 'Available',
          updatedAt: '$$NOW',
        },
      }], { updatePipeline: true });
    } catch (rollbackError) {
      console.error('Order inventory rollback failed', rollbackError);
    }
    throw error;
  }
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, skip } = pagination(req.query);
  const own = [{ buyer: req.user._id }, { seller: req.user._id }];
  const filter = { $or: own };
  if (req.query.direction === 'purchases') filter.buyer = req.user._id;
  if (req.query.direction === 'sales') filter.seller = req.user._id;
  if (req.query.orderType && ['Local', 'Wholesale'].includes(req.query.orderType)) {
    filter.orderType = req.query.orderType;
  }
  if (req.query.status) filter.status = req.query.status;
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, orders: orders.map(serializeOrder), pagination: paginationMeta(total, page, limit) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const order = await findOrder(req.params.id);
  requireParticipant(order, req.user);
  res.json({ success: true, order: serializeOrder(order) });
}));

async function updateStatus(req, res) {
  const order = await findOrder(req.params.id);
  const access = requireParticipant(order, req.user);
  const status = req.body?.status;
  const note = String(req.body?.note || '').trim();
  if (!TRANSITIONS[status] && !Object.hasOwn(TRANSITIONS, status)) {
    throw httpError(400, 'Invalid order status', 'VALIDATION_ERROR');
  }
  if (note.length > 500) throw httpError(400, 'Status note is too long', 'VALIDATION_ERROR');
  if (!access.seller && status !== 'Cancelled') {
    throw httpError(403, 'Only the seller can advance order status', 'FORBIDDEN');
  }
  if (!TRANSITIONS[order.status]?.includes(status)) {
    throw httpError(409, `Cannot change ${order.status} to ${status}`, 'INVALID_STATUS_TRANSITION');
  }
  if (status === 'Cancelled' && !order.listing) {
    throw httpError(409, 'Legacy order has no inventory reference to restore', 'INVENTORY_RESTORE_UNAVAILABLE');
  }
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { $set: { status }, $push: { timeline: { status, note: note || `Order updated to ${status}`, timestamp: new Date() } } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) throw httpError(409, 'Order status changed concurrently; reload and retry', 'STATUS_CONFLICT');

  if (status === 'Cancelled') {
    const Model = MODELS[order.orderType] || Listing;
    const restored = await Model.updateOne({ _id: order.listing }, [{
      $set: {
        quantity: { $add: [{ $ifNull: ['$quantity', 0] }, order.quantity] },
        availability: 'Available',
        updatedAt: '$$NOW',
      },
    }], { updatePipeline: true });
    if (restored.modifiedCount !== 1) {
      throw httpError(409, 'Order was cancelled but the referenced listing no longer exists', 'INVENTORY_RESTORE_UNAVAILABLE');
    }
  }
  const recipient = access.buyer && status === 'Cancelled' ? order.seller : order.buyer;
  await createNotification({
    user: recipient,
    type: 'order',
    title: `Order ${order.orderId} · ${status}`,
    message: note || `Order for ${order.item} moved to ${status}.`,
    link: '#/orders',
  });
  sendOrderStatusUpdate(updated, note).catch((err) => {
    console.warn('[Orders] WhatsApp status notification skipped:', err.message);
  });
  return res.json({ success: true, order: serializeOrder(updated) });
}

router.patch('/:id', asyncHandler(updateStatus));
router.patch('/:id/status', asyncHandler(updateStatus));

export default router;
