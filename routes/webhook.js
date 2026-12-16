import { Router } from "express";
import crypto from "node:crypto";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { downloadMedia, sendTextMessage } from "../services/whatsappService.js";
import {
  chatWithAssistant,
  extractListingFromText,
  transcribeAudio,
} from "../services/geminiService.js";
import User from "../models/User.js";
import Listing from "../models/Listing.js";

dotenv.config();

const router = Router();
const getVerifyToken = () => String(process.env.WHATSAPP_VERIFY_TOKEN || "").trim();
const getAppSecret = () => String(process.env.WHATSAPP_APP_SECRET || "").trim();

// Kept in this route to avoid changing the application's existing model exports.
const webhookMessageSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, unique: true },
    status: { type: String, enum: ["processing", "processed", "failed"], required: true },
    receivedAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);
const WebhookMessage = mongoose.models.WhatsAppWebhookMessage
  || mongoose.model("WhatsAppWebhookMessage", webhookMessageSchema);

const volatileMessageIds = new Set();
const VOLATILE_DEDUPE_LIMIT = 1000;

function getRawRequestBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === "string") return Buffer.from(req.rawBody, "utf8");
  if (Buffer.isBuffer(req.body)) return req.body;
  return null;
}

function hasValidMetaSignature(rawBody, signature, appSecret) {
  const match = typeof signature === "string"
    ? signature.match(/^sha256=([a-f0-9]{64})$/i)
    : null;
  if (!match || !rawBody) return false;
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest();
  const provided = Buffer.from(match[1], "hex");
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

function parseEventBody(req, rawBody) {
  if (!Buffer.isBuffer(req.body)) return req.body || {};
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
}

function parseListingJson(raw) {
  if (!raw) return null;
  let parsed;
  if (typeof raw === "object") {
    parsed = raw;
  } else {
    const cleaned = String(raw).replace(/```json/gi, "").replace(/```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  return {
    item: String(parsed?.item || "").trim(),
    qty: String(parsed?.qty || "").trim(),
    price: Number(parsed?.price),
    location: String(parsed?.location || "").trim(),
  };
}

function last10Digits(value) {
  return String(value || "").replace(/\D/g, "").slice(-10);
}

function isCompleteListing(listing) {
  return Boolean(
    listing
    && listing.item.length > 1
    && listing.qty
    && listing.location
    && Number.isFinite(listing.price)
    && listing.price > 0
  );
}

function appearsToBeListingIntent(text) {
  const lower = String(text || "").toLowerCase();
  const listingKeywords = [
    "sell", "bechna", "bechana", "bechni", "uplabdh", "available", "stock",
    "quintal", "qtl", "kg", "kilo", "ton", "tonnes", "rupees", "rs", "₹", "rate", "bhav",
  ];
  return listingKeywords.reduce((count, keyword) => count + (lower.includes(keyword) ? 1 : 0), 0) >= 2;
}

async function findOrCreateFarmer(whatsappId, profileName) {
  const phone = last10Digits(whatsappId);
  if (!/^\d{10}$/.test(phone) || mongoose.connection.readyState !== 1) return null;

  try {
    let user = await User.findOne({
      $or: [{ phone }, { whatsappId: String(whatsappId) }],
    });
    if (!user) {
      return await User.create({
        phone,
        whatsappId: String(whatsappId),
        name: profileName || "Farmer",
        role: "Farmer",
        source: "whatsapp",
      });
    }

    let changed = false;
    if (!user.whatsappId) {
      user.whatsappId = String(whatsappId);
      changed = true;
    }
    if (profileName && user.name === "Farmer") {
      user.name = profileName;
      changed = true;
    }
    if (changed) await user.save();
    return user;
  } catch (error) {
    console.warn("[WhatsApp Webhook] Farmer persistence failed:", error.message);
    return null;
  }
}

async function persistListing(listing, farmer, extractedText) {
  return Listing.create({
    item: listing.item,
    qty: listing.qty,
    price: listing.price,
    location: listing.location,
    farmerId: farmer._id,
    phone: farmer.phone,
    farmerName: farmer.name || "Farmer",
    source: "whatsapp",
    rawMessage: extractedText,
  });
}

async function processIncomingMessage(message, contact) {
  const from = message.from;
  const senderName = contact?.profile?.name || "Farmer";
  let extractedText = "";
  let isVoice = false;

  if (message.type === "text") {
    extractedText = String(message.text?.body || "").trim();
  } else if (message.type === "audio") {
    isVoice = true;
    const mediaId = message.audio?.id;
    const originalMimeType = message.audio?.mime_type || "audio/ogg";
    if (!mediaId) {
      await sendTextMessage(from, "Could not read that voice note. Please send it again; no transcription was produced.");
      return;
    }

    try {
      const { buffer, mimeType } = await downloadMedia(mediaId);
      extractedText = await transcribeAudio(buffer, mimeType || originalMimeType);
    } catch (error) {
      const reason = error?.code === "not_configured" ? "not configured" : "temporarily unavailable";
      await sendTextMessage(
        from,
        `Voice-note transcription is ${reason}. No transcription was generated. Please send your query or produce details as text.`
      );
      return;
    }
  } else {
    await sendTextMessage(
      from,
      "🌾 *Welcome to KrishiSarthi!*\n\nSend a crop-care question, or provide the produce item, quantity with unit, your price, and location for a listing. You can also send a voice note when transcription is configured."
    );
    return;
  }

  if (!String(extractedText).trim()) {
    await sendTextMessage(from, "No words were detected. Please try again; no transcription or listing was generated.");
    return;
  }

  if (appearsToBeListingIntent(extractedText)) {
    let listing;
    try {
      listing = parseListingJson(await extractListingFromText(extractedText));
    } catch (error) {
      const reason = error?.code === "not_configured" ? "not configured" : "unavailable";
      await sendTextMessage(
        from,
        `AI listing extraction is ${reason}. Your listing was not published and no listing details were generated. Please try again later or use the Local Market listing form.`
      );
      return;
    }

    if (!isCompleteListing(listing)) {
      await sendTextMessage(
        from,
        "The item, quantity, positive numeric price, and location could not all be verified. Your listing was not published. Please provide those details explicitly."
      );
      return;
    }

    if (mongoose.connection.readyState !== 1) {
      await sendTextMessage(
        from,
        "The listing database is unavailable, so your listing could not be saved and was not published. Please try again after the database connection is restored."
      );
      return;
    }

    const farmer = await findOrCreateFarmer(from, senderName);
    if (!farmer?._id) {
      await sendTextMessage(
        from,
        "Your farmer record could not be saved or verified, so the listing was not published. Please try again later."
      );
      return;
    }

    try {
      await persistListing(listing, farmer, extractedText);
    } catch (error) {
      console.error("[WhatsApp Webhook] Listing persistence failed:", error.message);
      await sendTextMessage(
        from,
        "Your listing could not be saved in MongoDB and was not published. Please try again later."
      );
      return;
    }

    await sendTextMessage(
      from,
      `✅ *Listing Published on KrishiSarthi*\n\n🌾 *Item:* ${listing.item}\n📦 *Quantity:* ${listing.qty}\n💰 *Recorded Price:* ₹${listing.price}\n📍 *Location:* ${listing.location}\n\nThe listing was saved in MongoDB and is now available in Local Market. Confirm price units and terms directly with buyers.`
    );
    return;
  }

  try {
    const aiReply = String(await chatWithAssistant(extractedText, "hi") || "").trim();
    if (!aiReply) {
      await sendTextMessage(from, "The AI provider returned no answer. No AI response was generated; please try again.");
      return;
    }
    const voicePrefix = isVoice ? `🎙️ *Voice Note Transcribed:* "${extractedText}"\n\n` : "";
    await sendTextMessage(from, `${voicePrefix}🌱 *KrishiSarthi Gemini AI:*\n\n${aiReply}`);
  } catch (error) {
    const reason = error?.code === "not_configured" ? "not configured" : "temporarily unavailable";
    await sendTextMessage(
      from,
      `KrishiSarthi AI is ${reason}. No AI answer was generated. Please try again later or use the relevant section of the KrishiSarthi web portal.`
    );
  }
}

router.get(["/", "/webhook", "/webhook/whatsapp"], (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const verifyToken = getVerifyToken();

  if (!verifyToken) {
    return res.status(503).json({
      success: false,
      error: "WhatsApp webhook verification is not configured",
      code: "not_configured",
      configured: false,
    });
  }
  if (mode === "subscribe" && token && token === verifyToken) {
    return res.status(200).send(challenge || "");
  }
  return res.status(403).json({
    success: false,
    error: "Webhook verification failed",
    code: "verification_failed",
    configured: true,
  });
});

function claimVolatileMessage(messageId) {
  if (volatileMessageIds.has(messageId)) return false;
  volatileMessageIds.add(messageId);
  if (volatileMessageIds.size > VOLATILE_DEDUPE_LIMIT) {
    volatileMessageIds.delete(volatileMessageIds.values().next().value);
  }
  return true;
}

async function claimIncomingMessage(messageId) {
  if (!messageId) return { claimed: true, persistent: false, messageId: null };

  if (mongoose.connection.readyState === 1) {
    try {
      await WebhookMessage.create({ messageId, status: "processing" });
      return { claimed: true, persistent: true, messageId };
    } catch (error) {
      if (error?.code === 11000) return { claimed: false, persistent: true, messageId };
      // Without a receipt, processing could duplicate listing and notification side effects.
      console.error("[WhatsApp Webhook] Could not persist message receipt:", error.message);
      return { claimed: false, persistent: false, messageId };
    }
  }

  return {
    claimed: claimVolatileMessage(messageId),
    persistent: false,
    messageId,
  };
}

async function finalizeIncomingMessage(receipt, status) {
  if (!receipt.persistent || mongoose.connection.readyState !== 1) return;
  try {
    await WebhookMessage.updateOne(
      { messageId: receipt.messageId },
      { $set: { status, processedAt: new Date() } }
    ).maxTimeMS(2000);
  } catch (error) {
    console.warn("[WhatsApp Webhook] Could not finalize message receipt:", error.message);
  }
}

async function handleIncomingPayload(body) {
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];

      for (const message of messages) {
        if (!message?.from) continue;
        const receipt = await claimIncomingMessage(message.id);
        if (!receipt.claimed) continue;

        const contact = contacts.find((candidate) => candidate.wa_id === message.from) || contacts[0];
        try {
          await processIncomingMessage(message, contact);
          await finalizeIncomingMessage(receipt, "processed");
        } catch (error) {
          await finalizeIncomingMessage(receipt, "failed");
          console.error("[WhatsApp Webhook] Message processing error:", error.message);
          try {
            await sendTextMessage(
              message.from,
              "KrishiSarthi could not process this message. No listing or AI result was saved; please try again."
            );
          } catch (sendError) {
            console.error("[WhatsApp Webhook] Could not send error notice:", sendError.message);
          }
        }
      }
    }
  }
}

function ackMeta(res) {
  if (!res.headersSent) res.status(200).send("EVENT_RECEIVED");
}

router.post(["/", "/webhook", "/webhook/whatsapp"], (req, res) => {
  const appSecret = getAppSecret();
  if (!appSecret) {
    return res.status(503).json({
      success: false,
      error: "WhatsApp webhook signature verification is not configured",
      code: "not_configured",
      configured: false,
    });
  }

  const rawBody = getRawRequestBody(req);
  if (!rawBody) {
    return res.status(503).json({
      success: false,
      error: "The raw request body is required for Meta signature verification",
      code: "raw_body_required",
      configured: true,
    });
  }
  if (!hasValidMetaSignature(rawBody, req.get("X-Hub-Signature-256"), appSecret)) {
    return res.status(401).json({
      success: false,
      error: "Invalid Meta webhook signature",
      code: "invalid_signature",
      configured: true,
    });
  }

  const payload = parseEventBody(req, rawBody);
  if (!payload) {
    return res.status(400).json({
      success: false,
      error: "Invalid webhook JSON",
      code: "invalid_json",
      configured: true,
    });
  }

  ackMeta(res);
  setImmediate(() => {
    handleIncomingPayload(payload).catch((error) => {
      console.error("[WhatsApp Webhook] Asynchronous processing error:", error.message);
    });
  });
});

export default router;
