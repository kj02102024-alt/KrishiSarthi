import dotenv from "dotenv";

dotenv.config();

const DEFAULT_API_VERSION = "v20.0";
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_RETRIES = 1;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function getToken() {
  return String(process.env.WHATSAPP_TOKEN || "").trim();
}

function getPhoneNumberId() {
  return String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
}

function getApiVersion() {
  const version = String(process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION).trim();
  return /^v\d+\.\d+$/.test(version) ? version : DEFAULT_API_VERSION;
}

function getApiBase() {
  return `https://graph.facebook.com/${getApiVersion()}`;
}

function getTimeoutMs() {
  return boundedInteger(process.env.WHATSAPP_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 250, 60000);
}

function getMaxRetries() {
  return boundedInteger(process.env.WHATSAPP_MAX_RETRIES, DEFAULT_MAX_RETRIES, 0, 2);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isWhatsAppConfigured() {
  return Boolean(getToken() && getPhoneNumberId());
}

/** Safe for public config/health responses; contains no tokens or phone-number IDs. */
export function getWhatsAppConfigStatus() {
  const tokenConfigured = Boolean(getToken());
  const phoneNumberIdConfigured = Boolean(getPhoneNumberId());
  return {
    configured: tokenConfigured && phoneNumberIdConfigured,
    sendingConfigured: tokenConfigured && phoneNumberIdConfigured,
    mediaDownloadConfigured: tokenConfigured,
    accessTokenConfigured: tokenConfigured,
    phoneNumberIdConfigured,
    verifyTokenConfigured: Boolean(String(process.env.WHATSAPP_VERIFY_TOKEN || "").trim()),
    appSecretConfigured: Boolean(String(process.env.WHATSAPP_APP_SECRET || "").trim()),
    apiVersion: getApiVersion(),
    timeoutMs: getTimeoutMs(),
    maxRetries: getMaxRetries(),
  };
}

function integrationError(message, code, status) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function result(status, configured, properties = {}) {
  const accepted = status === "accepted";
  return {
    success: accepted,
    status,
    configured,
    accepted,
    delivered: false,
    ...properties,
  };
}

/** Format an Indian or international WhatsApp recipient as digits only. */
export function formatWhatsAppRecipient(rawPhone) {
  if (!rawPhone) return "";
  let digits = String(rawPhone).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) digits = `91${digits.slice(1)}`;
  return digits;
}

async function fetchWithRetry(url, options = {}) {
  const attempts = getMaxRetries() + 1;
  let lastError;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(getTimeoutMs()),
      });
      if (RETRYABLE_STATUSES.has(response.status) && attempt < attempts - 1) {
        await sleep(250 * 2 ** attempt);
        continue;
      }
      return response;
    } catch (cause) {
      const timedOut = cause?.name === "TimeoutError" || cause?.name === "AbortError";
      lastError = integrationError(
        timedOut ? "WhatsApp provider request timed out" : "Could not reach WhatsApp provider",
        timedOut ? "timeout" : "network_error",
        timedOut ? 504 : 502
      );
      lastError.cause = cause;
      if (attempt < attempts - 1) await sleep(250 * 2 ** attempt);
    }
  }

  throw lastError || integrationError("WhatsApp provider request failed", "provider_error", 502);
}

export async function downloadMedia(mediaId) {
  const token = getToken();
  if (!token) {
    throw integrationError("WhatsApp media download is not configured", "not_configured", 503);
  }
  if (!mediaId) throw integrationError("A media ID is required", "invalid_media", 400);

  const metadataResponse = await fetchWithRetry(
    `${getApiBase()}/${encodeURIComponent(String(mediaId))}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!metadataResponse.ok) {
    throw integrationError(
      `WhatsApp media metadata request failed with HTTP ${metadataResponse.status}`,
      "provider_error",
      502
    );
  }

  let metadata;
  try {
    metadata = await metadataResponse.json();
  } catch (cause) {
    throw integrationError("WhatsApp media metadata was invalid", "invalid_provider_response", 502);
  }

  let downloadUrl;
  try {
    downloadUrl = new URL(metadata.url);
    if (downloadUrl.protocol !== "https:") throw new Error("Unsupported protocol");
  } catch {
    throw integrationError("WhatsApp returned no valid media URL", "invalid_provider_response", 502);
  }

  const fileResponse = await fetchWithRetry(downloadUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": "curl/7.64.1",
    },
  });
  if (!fileResponse.ok) {
    throw integrationError(
      `WhatsApp media download failed with HTTP ${fileResponse.status}`,
      "provider_error",
      502
    );
  }

  const buffer = Buffer.from(await fileResponse.arrayBuffer());
  return { buffer, mimeType: metadata.mime_type || "audio/ogg" };
}

/**
 * Send text through Meta Cloud API. A 2xx response means accepted by Meta only;
 * delivery requires a later status webhook and is never inferred here.
 */
export async function sendTextMessage(to, body) {
  if (!isWhatsAppConfigured()) {
    return result("not_configured", false, {
      error: "WhatsApp Cloud API is not configured",
    });
  }

  const recipient = formatWhatsAppRecipient(to);
  if (!recipient) {
    return result("invalid_recipient", true, { error: "A valid recipient is required" });
  }
  if (typeof body !== "string" || !body.trim()) {
    return result("invalid_message", true, { error: "Message text is required" });
  }

  let response;
  try {
    response = await fetchWithRetry(
      `${getApiBase()}/${encodeURIComponent(getPhoneNumberId())}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "text",
          text: { body },
        }),
      }
    );
  } catch (error) {
    return result(error.code === "timeout" ? "timeout" : "network_error", true, {
      error: error.message,
    });
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    // A 2xx without JSON is still provider acceptance, but has no message ID.
  }

  if (!response.ok) {
    return result("provider_error", true, {
      error: `WhatsApp provider returned HTTP ${response.status}`,
      providerStatus: response.status,
    });
  }

  return result("accepted", true, {
    messageId: data?.messages?.[0]?.id || null,
    providerStatus: response.status,
  });
}

/** Send interactive reply buttons (max 3 buttons per Meta Cloud API spec). */
export async function sendInteractiveButtons(to, bodyText, buttons = [], { headerText = "", footerText = "" } = {}) {
  if (!isWhatsAppConfigured()) {
    return result("not_configured", false, { error: "WhatsApp Cloud API is not configured" });
  }
  const recipient = formatWhatsAppRecipient(to);
  if (!recipient) return result("invalid_recipient", true, { error: "A valid recipient is required" });
  const validButtons = buttons
    .filter((btn) => btn?.id && btn?.title)
    .slice(0, 3)
    .map((btn) => ({
      type: "reply",
      reply: {
        id: String(btn.id).slice(0, 256),
        title: String(btn.title).slice(0, 20),
      },
    }));
  if (!validButtons.length) return sendTextMessage(to, bodyText);

  const interactive = {
    type: "button",
    body: { text: String(bodyText || "").slice(0, 1024) },
    action: { buttons: validButtons },
  };
  if (headerText) interactive.header = { type: "text", text: String(headerText).slice(0, 60) };
  if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

  let response;
  try {
    response = await fetchWithRetry(
      `${getApiBase()}/${encodeURIComponent(getPhoneNumberId())}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "interactive",
          interactive,
        }),
      }
    );
  } catch (error) {
    return result(error.code === "timeout" ? "timeout" : "network_error", true, { error: error.message });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return result("provider_error", true, {
      error: `WhatsApp provider returned HTTP ${response.status}`,
      providerStatus: response.status,
    });
  }
  return result("accepted", true, {
    messageId: data?.messages?.[0]?.id || null,
    providerStatus: response.status,
  });
}

/** Send interactive list menu (up to 10 rows across sections per Meta Cloud API spec). */
export async function sendInteractiveList(to, bodyText, buttonText, sections = [], { headerText = "", footerText = "" } = {}) {
  if (!isWhatsAppConfigured()) {
    return result("not_configured", false, { error: "WhatsApp Cloud API is not configured" });
  }
  const recipient = formatWhatsAppRecipient(to);
  if (!recipient) return result("invalid_recipient", true, { error: "A valid recipient is required" });
  const normalizedSections = sections
    .map((section) => ({
      title: String(section.title || "Options").slice(0, 24),
      rows: (section.rows || []).slice(0, 10).map((row) => ({
        id: String(row.id).slice(0, 200),
        title: String(row.title).slice(0, 24),
        ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
      })),
    }))
    .filter((section) => section.rows.length > 0);
  if (!normalizedSections.length) return sendTextMessage(to, bodyText);

  const interactive = {
    type: "list",
    body: { text: String(bodyText || "").slice(0, 1024) },
    action: {
      button: String(buttonText || "Options").slice(0, 20),
      sections: normalizedSections,
    },
  };
  if (headerText) interactive.header = { type: "text", text: String(headerText).slice(0, 60) };
  if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

  let response;
  try {
    response = await fetchWithRetry(
      `${getApiBase()}/${encodeURIComponent(getPhoneNumberId())}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "interactive",
          interactive,
        }),
      }
    );
  } catch (error) {
    return result(error.code === "timeout" ? "timeout" : "network_error", true, { error: error.message });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return result("provider_error", true, {
      error: `WhatsApp provider returned HTTP ${response.status}`,
      providerStatus: response.status,
    });
  }
  return result("accepted", true, {
    messageId: data?.messages?.[0]?.id || null,
    providerStatus: response.status,
  });
}

/**
 * Send OTP via Meta Cloud API. Uses WHATSAPP_OTP_TEMPLATE authentication template
 * when configured (required for business-initiated messages outside the 24h window);
 * falls back to a plain text message otherwise.
 */
export async function sendOtpMessage(to, otp, expiryMinutes = 5) {
  if (!isWhatsAppConfigured()) {
    return result("not_configured", false, { error: "WhatsApp Cloud API is not configured" });
  }
  const recipient = formatWhatsAppRecipient(to);
  if (!recipient) return result("invalid_recipient", true, { error: "A valid recipient is required" });
  const templateName = String(process.env.WHATSAPP_OTP_TEMPLATE || "").trim();
  const templateLang = String(process.env.WHATSAPP_OTP_TEMPLATE_LANG || "en_US").trim();

  if (templateName) {
    let response;
    try {
      response = await fetchWithRetry(
        `${getApiBase()}/${encodeURIComponent(getPhoneNumberId())}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${getToken()}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: recipient,
            type: "template",
            template: {
              name: templateName,
              language: { code: templateLang },
              components: [
                {
                  type: "body",
                  parameters: [{ type: "text", text: String(otp) }],
                },
                {
                  type: "button",
                  sub_type: "url",
                  index: "0",
                  parameters: [{ type: "text", text: String(otp) }],
                },
              ],
            },
          }),
        }
      );
    } catch (error) {
      return result(error.code === "timeout" ? "timeout" : "network_error", true, { error: error.message });
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return result("provider_error", true, {
        error: `WhatsApp OTP template returned HTTP ${response.status}`,
        providerStatus: response.status,
      });
    }
    return result("accepted", true, {
      messageId: data?.messages?.[0]?.id || null,
      providerStatus: response.status,
      template: templateName,
    });
  }

  return sendTextMessage(
    recipient,
    `Your KrishiSarthi verification code is *${otp}*.\n\nIt expires in ${expiryMinutes} minutes. Do not share this code with anyone.`
  );
}

/** Notify batch participants about a route status update or cancellation. */
export async function sendRouteStatusUpdate(recipientPhone, batch, note = "") {
  if (!batch || !recipientPhone) return result("invalid_recipient", isWhatsAppConfigured());
  const noteLine = note ? `\n📝 *Note:* ${note}` : "";
  const text = `🚚 *KrishiSarthi Logistics Route Update*

Route *${batch.batchId}* (${batch.origin} → ${batch.destination}) is now:
👉 *${String(batch.status || "Updated").toUpperCase()}*${noteLine}

Open KrishiSarthi Logistics to view route details.`;
  return sendTextMessage(recipientPhone, text);
}

function summarizeNotifications(results) {
  if (!results.length) return result("invalid_recipient", isWhatsAppConfigured());
  const accepted = results.every((entry) => entry.status === "accepted");
  return result(accepted ? "accepted" : "partial_failure", isWhatsAppConfigured(), {
    success: accepted,
    results,
  });
}

export async function sendOrderConfirmation(order) {
  if (!order) return result("invalid_order", isWhatsAppConfigured());

  const appBaseUrl = process.env.APP_URL || "https://krishisarthi-xb2y.onrender.com";
  const trackingLink = `${appBaseUrl}/#sec-orders`;
  const buyerText = `🌱 *KrishiSarthi Order Confirmation*

Hello ${order.buyerName || "Farmer"},
Your order has been placed.

📦 *Order ID:* ${order.orderId}
🌾 *Produce:* ${order.item}
⚖️ *Quantity:* ${order.qty}
💰 *Recorded Amount:* ₹${order.price}
📍 *Delivery Destination:* ${order.deliveryAddress || "As agreed by buyer and seller"}

Payment is arranged directly between buyer and seller; KrishiSarthi does not process it.
Open Orders: ${trackingLink}`;

  const results = [];
  if (order.buyerPhone) results.push(await sendTextMessage(order.buyerPhone, buyerText));

  if (order.sellerPhone && order.sellerPhone !== order.buyerPhone) {
    const sellerText = `🔔 *New Produce Order Received*

Hello ${order.sellerName || "Farmer"},
A buyer has placed an order from your listing on KrishiSarthi.

📦 *Order ID:* ${order.orderId}
🌾 *Produce:* ${order.item} (${order.qty})
💰 *Recorded Amount:* ₹${order.price}
👤 *Buyer:* ${order.buyerName || "Buyer"} (+91 ${order.buyerPhone})

Please prepare the produce only after confirming the order and payment terms directly with the buyer.`;
    results.push(await sendTextMessage(order.sellerPhone, sellerText));
  }

  return summarizeNotifications(results);
}

export async function sendOrderStatusUpdate(order, note = "") {
  if (!order) return result("invalid_order", isWhatsAppConfigured());
  if (!order.buyerPhone) return result("invalid_recipient", isWhatsAppConfigured());

  const statusIcons = {
    "Order Placed": "📝",
    Dispatched: "🚚",
    "In Transit": "🛣️",
    Delivered: "✅",
    Cancelled: "❌",
  };
  const icon = statusIcons[order.status] || "📦";
  const statusNote = note ? `\n📝 *Update Note:* ${note}` : "";
  const statusText = String(order.status || "Updated").toUpperCase();
  const closing = order.status === "Delivered"
    ? "This order has been marked Delivered in KrishiSarthi."
    : "Open Orders in KrishiSarthi to view the recorded status history.";

  const text = `${icon} *KrishiSarthi Order Status Update*

Order *${order.orderId}* is now:
👉 *${statusText}*

🌾 *Item:* ${order.item} (${order.qty})
💰 *Recorded Amount:* ₹${order.price}${statusNote}

${closing}`;

  return sendTextMessage(order.buyerPhone, text);
}

export async function sendPoolCreatedAlert(pool) {
  if (!pool) return result("invalid_pool", isWhatsAppConfigured());
  if (!pool.hostFarmerPhone) return result("invalid_recipient", isWhatsAppConfigured());

  const savings = pool.estimatedSavings
    ? `\n💰 *Recorded Savings Estimate:* ${pool.estimatedSavings}`
    : "";
  const text = `🌾 *KrishiSarthi Wholesale Farmer Pool*

Hello ${pool.hostFarmerName || "Farmer"},
A wholesale logistics freight pool has been created.

📋 *Pool ID:* ${pool.poolId}
🌱 *Crop:* ${pool.cropType}
⚖️ *Recorded Combined Load:* ${pool.totalQuantity} Quintals
🎯 *Target Mandi:* ${pool.targetMarket}${savings}

Open KrishiSarthi to review the pool and any confirmed carrier details.`;

  return sendTextMessage(pool.hostFarmerPhone, text);
}

export async function sendPoolInviteAlert(pool, farmerPhone, farmerName = "Farmer") {
  if (!pool) return result("invalid_pool", isWhatsAppConfigured());
  if (!farmerPhone) return result("invalid_recipient", isWhatsAppConfigured());

  const savings = pool.estimatedSavings
    ? `\n💰 *Recorded Savings Estimate:* ${pool.estimatedSavings}`
    : "";
  const text = `🤝 *KrishiSarthi Wholesale Freight Pool Invitation*

Hello ${farmerName},
You have been invited by ${pool.hostFarmerName || "a producer"} to join a shared wholesale logistics pool.

📋 *Pool ID:* ${pool.poolId}
🌾 *Produce:* ${pool.cropType}
🎯 *Destination Mandi:* ${pool.targetMarket}${savings}

Log in to KrishiSarthi to review the pool. Carrier and dispatch details are confirmed only when shown in a saved booking.`;

  return sendTextMessage(farmerPhone, text);
}
