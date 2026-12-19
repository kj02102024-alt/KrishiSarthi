import { Router } from "express";
import crypto from "node:crypto";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { downloadMedia, sendTextMessage } from "../services/whatsappService.js";
import { transcribeAudio } from "../services/geminiService.js";
import { handleWhatsAppText } from "../services/whatsappMarketplace.js";
import WhatsAppMessageLog from "../models/WhatsAppMessageLog.js";

dotenv.config();

const router = Router();
const getVerifyToken = () => String(process.env.WHATSAPP_VERIFY_TOKEN || "").trim();
const getAppSecret = () => String(process.env.WHATSAPP_APP_SECRET || "").trim();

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

async function processStatusUpdate(statusEvent) {
  const messageId = statusEvent?.id;
  const status = statusEvent?.status;
  if (!messageId || !["sent", "delivered", "read", "failed"].includes(status)) return;
  if (mongoose.connection.readyState !== 1) return;
  const firstError = Array.isArray(statusEvent.errors) ? statusEvent.errors[0] : null;
  const timestamp = statusEvent.timestamp ? new Date(Number(statusEvent.timestamp) * 1000) : null;
  try {
    await WhatsAppMessageLog.findOneAndUpdate(
      { messageId },
      {
        $set: {
          recipient: statusEvent.recipient_id || "",
          status,
          errorCode: firstError?.code !== undefined ? String(firstError.code) : null,
          errorTitle: firstError?.title || null,
          providerTimestamp: timestamp && !Number.isNaN(timestamp.getTime()) ? timestamp : null,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    console.warn("[WhatsApp Webhook] Could not persist message status:", error.message);
  }
}

async function processIncomingMessage(message, contact) {
  const from = message.from;
  const senderName = contact?.profile?.name || "Farmer";
  let extractedText = "";
  let interactiveId = "";

  if (message.type === "text") {
    extractedText = String(message.text?.body || "").trim();
  } else if (message.type === "interactive") {
    interactiveId = String(
      message.interactive?.button_reply?.id
      || message.interactive?.list_reply?.id
      || ""
    ).trim();
    extractedText = String(
      message.interactive?.button_reply?.title
      || message.interactive?.list_reply?.title
      || interactiveId
    ).trim();
  } else if (message.type === "audio") {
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
      "🌾 *Welcome to KrishiSarthi!*\n\nSend *MENU* to browse produce, sell crops, check orders, post demands, or join shared freight routes. You can also send a voice note when transcription is configured."
    );
    return;
  }

  if (!extractedText && !interactiveId) {
    await sendTextMessage(from, "No words were detected. Send *MENU* to use KrishiSarthi commands.");
    return;
  }

  await handleWhatsAppText({ from, senderName, text: extractedText, interactiveId });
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
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const statusEvent of statuses) {
        await processStatusUpdate(statusEvent);
      }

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
              "KrishiSarthi could not process this message. No listing, order, or AI result was saved; please try again."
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
