import dotenv from "dotenv";

dotenv.config();

const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const API_BASE = "https://graph.facebook.com/v20.0";

/**
 * Format any mobile number into WhatsApp E.164 compliant recipient string (digits only).
 * Defaults to +91 (India) if 10 digits are provided.
 */
export function formatWhatsAppRecipient(rawPhone) {
  if (!rawPhone) return "";
  let digits = String(rawPhone).replace(/\D/g, "");
  if (!digits) return "";

  // If 10 digits (standard Indian mobile number), prepend 91
  if (digits.length === 10) {
    digits = "91" + digits;
  }
  // If starts with 0 and followed by 10 digits, replace leading 0 with 91
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = "91" + digits.slice(1);
  }

  return digits;
}

export async function downloadMedia(mediaId) {
  if (!WHATSAPP_TOKEN) {
    throw new Error("WHATSAPP_TOKEN is not configured.");
  }

  // Step 1: Fetch media metadata
  const metaRes = await fetch(`${API_BASE}/${mediaId}`, {
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
  });

  if (!metaRes.ok) {
    throw new Error(`Failed to fetch media metadata: ${metaRes.status}`);
  }

  const meta = await metaRes.json();
  const downloadUrl = meta.url;
  const mimeType = meta.mime_type || "audio/ogg";

  // Step 2: Download actual audio/media file
  const fileRes = await fetch(downloadUrl, {
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "User-Agent": "curl/7.64.1", // Meta Cloud API requires standard user agent
    },
  });

  if (!fileRes.ok) {
    throw new Error(`Failed to download media file: ${fileRes.status}`);
  }

  const arrayBuffer = await fileRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  return { buffer, mimeType };
}

/**
 * Sends a WhatsApp text message to an individual phone number via Meta Cloud API.
 */
export async function sendTextMessage(to, body) {
  const recipient = formatWhatsAppRecipient(to);
  if (!recipient) {
    console.warn("[WhatsApp] Cannot send message: Missing or invalid phone number.");
    return false;
  }

  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.warn(
      `[WhatsApp] Message to ${recipient} simulated (WHATSAPP_TOKEN or PHONE_NUMBER_ID not set):\n"${body}"`
    );
    return true;
  }

  try {
    const res = await fetch(`${API_BASE}/${PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient,
        type: "text",
        text: { body },
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      console.error(
        `[WhatsApp] Send error (${res.status}) to ${recipient}:`,
        JSON.stringify(data)
      );
      return false;
    }

    console.log(`[WhatsApp] Message successfully sent to ${recipient} (id: ${data.messages?.[0]?.id || "ok"})`);
    return true;
  } catch (err) {
    console.error(`[WhatsApp] Network error sending message to ${recipient}:`, err.message);
    return false;
  }
}

/**
 * Trigger automated WhatsApp Order Confirmation to buyer and seller
 */
export async function sendOrderConfirmation(order) {
  if (!order) return;

  const appBaseUrl = process.env.APP_URL || "https://krishisarthi.org";
  const trackingLink = `${appBaseUrl}/#sec-orders`;

  const buyerText =
`🌱 *KrishiSarthi Order Confirmation*

Hello ${order.buyerName || "Farmer"},
Your order has been placed successfully!

📦 *Order ID:* ${order.orderId}
🌾 *Produce:* ${order.item}
⚖️ *Quantity:* ${order.qty}
💰 *Total Amount:* ₹${order.price}
🔒 *Escrow Status:* Payment reserved safely in bank escrow.
📍 *Delivery Destination:* ${order.deliveryAddress || "As per agreement"}

🚚 *Live Tracking:*
${trackingLink}

Thank you for choosing KrishiSarthi Direct Farm Trade!`;

  if (order.buyerPhone) {
    await sendTextMessage(order.buyerPhone, buyerText);
  }

  // Also notify seller if a seller phone number is available
  if (order.sellerPhone && order.sellerPhone !== order.buyerPhone) {
    const sellerText =
`🔔 *New Produce Order Received!*

Hello ${order.sellerName || "Farmer"},
A buyer has reserved produce from your listing on KrishiSarthi.

📦 *Order ID:* ${order.orderId}
🌾 *Produce:* ${order.item} (${order.qty})
💰 *Escrow Payment:* ₹${order.price} (Secured)
👤 *Buyer:* ${order.buyerName || "Buyer"} (+91 ${order.buyerPhone})

Please prepare the produce for dispatch. Escrow payout will be credited to your bank account upon delivery.`;

    await sendTextMessage(order.sellerPhone, sellerText);
  }
}

/**
 * Trigger automated WhatsApp Order Status Update to buyer
 */
export async function sendOrderStatusUpdate(order, note = "") {
  if (!order || !order.buyerPhone) return;

  const statusIcons = {
    "Order Placed": "📝",
    "Dispatched": "🚚",
    "In Transit": "🛣️",
    "Delivered": "✅",
    "Cancelled": "❌",
  };

  const icon = statusIcons[order.status] || "📦";
  const statusNote = note ? `\n📝 *Update Note:* ${note}` : "";

  const text =
`${icon} *KrishiSarthi Order Status Update*

Order *${order.orderId}* is now:
👉 *${order.status.toUpperCase()}*

🌾 *Item:* ${order.item} (${order.qty})
💰 *Amount:* ₹${order.price}${statusNote}

${order.status === "Delivered"
  ? "🎉 Produce delivered! Bank escrow payout has been released to the producer. Thank you!"
  : "🚚 Your shipment is progressing on schedule. Track updates anytime on KrishiSarthi."}`;

  await sendTextMessage(order.buyerPhone, text);
}

/**
 * Trigger automated WhatsApp alert when a Wholesale Farmer Pool is formed
 */
export async function sendPoolCreatedAlert(pool) {
  if (!pool) return;

  const text =
`🌾 *KrishiSarthi Wholesale Farmer Pool Formed!*

Congratulations ${pool.hostFarmerName || "Farmer"},
Your wholesale logistics freight pool is now active!

📋 *Pool ID:* ${pool.poolId}
🌱 *Crop:* ${pool.cropType}
⚖️ *Total Combined Load:* ${pool.totalQuantity} Quintals
🎯 *Target Mandi:* ${pool.targetMarket}
💰 *Estimated Freight Savings:* ${pool.estimatedSavings || "~25-30%"}

🤝 Nearby farmers have been coordinated. We will notify you once carrier space is dispatched.`;

  if (pool.hostFarmerPhone) {
    await sendTextMessage(pool.hostFarmerPhone, text);
  }
}

/**
 * Trigger automated WhatsApp invite alert to a nearby farmer joined into a pool
 */
export async function sendPoolInviteAlert(pool, farmerPhone, farmerName = "Farmer") {
  if (!farmerPhone) return;

  const text =
`🤝 *KrishiSarthi Wholesale Freight Pool Invitation*

Hello ${farmerName},
You have been invited by ${pool.hostFarmerName || "a nearby producer"} to join a shared wholesale logistics batch!

📋 *Pool ID:* ${pool.poolId}
🌾 *Produce:* ${pool.cropType}
🎯 *Destination Mandi:* ${pool.targetMarket}
💰 *Freight Savings:* Save ${pool.estimatedSavings || "up to 30%"} by pooling truck transit.

Log in to KrishiSarthi to view freight timings and confirm dispatch.`;

  await sendTextMessage(farmerPhone, text);
}
