import { Router } from "express";
import Order from "../models/Order.js";
import {
  sendOrderConfirmation,
  sendOrderStatusUpdate,
} from "../services/whatsappService.js";

const router = Router();

function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

// Generate human-friendly order ID e.g. ORD-M18X9A-4021
function generateOrderId() {
  const timeHex = Date.now().toString(36).toUpperCase();
  const randNum = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${timeHex}-${randNum}`;
}

/**
 * POST /api/orders or /orders
 * Create a new order with escrow status "Order Placed"
 */
router.post(["/", "/orders"], async (req, res) => {
  try {
    const {
      buyerPhone,
      buyerName,
      sellerPhone,
      sellerName,
      item,
      qty,
      price,
      deliveryAddress,
      orderType,
    } = req.body;

    const cleanBuyerPhone = normalizePhone(buyerPhone);
    if (!cleanBuyerPhone) {
      return res.status(400).json({ error: "Buyer phone number is required" });
    }
    if (!item || !qty || price == null) {
      return res.status(400).json({ error: "Item, quantity, and price are required" });
    }

    const orderId = generateOrderId();
    const cleanSellerPhone = normalizePhone(sellerPhone);

    const initialTimeline = [
      {
        status: "Order Placed",
        timestamp: new Date(),
        note: "Order created and payment reserved in bank escrow.",
      },
    ];

    const order = await Order.create({
      orderId,
      buyerPhone: cleanBuyerPhone,
      buyerName: buyerName || "Buyer",
      sellerPhone: cleanSellerPhone,
      sellerName: sellerName || "Seller",
      item: String(item).trim(),
      qty: String(qty).trim(),
      price: Number(price),
      deliveryAddress: String(deliveryAddress || "").trim(),
      orderType: orderType === "Wholesale" ? "Wholesale" : "Local",
      status: "Order Placed",
      timeline: initialTimeline,
    });

    // Automated WhatsApp Order Confirmation Notification (asynchronous)
    sendOrderConfirmation(order).catch((err) => {
      console.warn("[Orders] WhatsApp order confirmation dispatch notice:", err.message);
    });

    res.status(201).json({ success: true, order });
  } catch (err) {
    console.error("Order creation error:", err);
    res.status(500).json({ error: "Failed to place order: " + err.message });
  }
});

/**
 * GET /api/orders or /orders
 * Fetch orders, optionally filtered by ?phone=XXXXXXXXXX
 */
router.get(["/", "/orders"], async (req, res) => {
  try {
    const filter = {};
    if (req.query.phone) {
      const cleanPhone = normalizePhone(req.query.phone);
      filter.$or = [{ buyerPhone: cleanPhone }, { sellerPhone: cleanPhone }];
    }

    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, orders });
  } catch (err) {
    console.error("Fetch orders error:", err);
    res.status(500).json({ error: "Failed to load orders", orders: [] });
  }
});

/**
 * GET /api/orders/:id or /orders/:id
 * Fetch single order by orderId or _id
 */
router.get(["/:id", "/orders/:id"], async (req, res) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : null }],
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    res.json({ success: true, order });
  } catch (err) {
    console.error("Get order error:", err);
    res.status(500).json({ error: "Failed to fetch order" });
  }
});

/**
 * PATCH /api/orders/:id/status or /orders/:id/status
 * Advance or update order status (Order Placed -> Dispatched -> In Transit -> Delivered)
 */
router.patch(["/:id/status", "/orders/:id/status"], async (req, res) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    const validStatuses = ["Order Placed", "Dispatched", "In Transit", "Delivered", "Cancelled"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : null }],
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    order.status = status;
    order.timeline.push({
      status,
      timestamp: new Date(),
      note: note || `Order updated to ${status}`,
    });

    await order.save();

    // Automated WhatsApp Order Status Update Notification (asynchronous)
    sendOrderStatusUpdate(order, note).catch((err) => {
      console.warn("[Orders] WhatsApp status update dispatch notice:", err.message);
    });

    res.json({ success: true, order });
  } catch (err) {
    console.error("Update order status error:", err);
    res.status(500).json({ error: "Failed to update order status" });
  }
});

/**
 * POST /api/orders/:id/notify or /orders/:id/notify
 * Manually trigger or re-send WhatsApp status notification
 */
router.post(["/:id/notify", "/orders/:id/notify"], async (req, res) => {
  try {
    const { id } = req.params;
    const { note } = req.body || {};

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : null }],
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const sent = await sendOrderStatusUpdate(order, note || `Status check: ${order.status}`);
    res.json({ success: true, message: "WhatsApp notification dispatched", delivered: sent });
  } catch (err) {
    console.error("Order notify error:", err);
    res.status(500).json({ error: "Failed to trigger notification: " + err.message });
  }
});

export default router;
