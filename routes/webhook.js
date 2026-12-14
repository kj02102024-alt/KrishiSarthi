import { Router } from "express";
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
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || "krishisarthi_webhook_secret";

/**
 * Parse Gemini extractListingFromText output into a normalized object.
 */
function parseListingJson(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;

  const cleaned = String(raw)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return {
      item: String(parsed.item || "").trim(),
      qty: String(parsed.qty || "").trim(),
      price: Number(parsed.price) || 0,
      location: String(parsed.location || "").trim(),
    };
  } catch (error) {
    console.error("Listing JSON parse error:", error);
    return null;
  }
}

function last10Digits(value) {
  return String(value || "").replace(/\D/g, "").slice(-10);
}

function isCompleteListing(listing) {
  return (
    listing &&
    listing.item &&
    listing.item.length > 1 &&
    listing.qty &&
    listing.location &&
    Number(listing.price) > 0
  );
}

function appearsToBeListingIntent(text) {
  const lower = String(text || "").toLowerCase();
  const listingKeywords = [
    "sell", "bechna", "bechana", "bechni", "uplabdh", "available", "stock",
    "quintal", "qtl", "kg", "kilo", "ton", "tonnes", "rupees", "rs", "₹", "rate", "bhav"
  ];
  let matches = 0;
  for (const kw of listingKeywords) {
    if (lower.includes(kw)) matches++;
  }
  return matches >= 2;
}

async function findOrCreateFarmer(whatsappId, profileName) {
  const phone = last10Digits(whatsappId);
  if (!phone) return null;

  if (mongoose.connection.readyState !== 1) {
    return { phone, name: profileName || "Farmer", role: "Farmer" };
  }

  try {
    let user = await User.findOne({
      $or: [{ phone }, { whatsappId: String(whatsappId) }],
    });

    if (!user) {
      user = await User.create({
        phone,
        whatsappId: String(whatsappId),
        name: profileName || "Farmer",
        role: "Farmer",
        source: "whatsapp",
      });
    } else {
      if (!user.whatsappId) user.whatsappId = String(whatsappId);
      if (profileName && user.name === "Farmer") user.name = profileName;
      await user.save();
    }

    return user;
  } catch (err) {
    console.warn("[WhatsApp Webhook] User lookup warning:", err.message);
    return { phone, name: profileName || "Farmer", role: "Farmer" };
  }
}

async function processIncomingMessage(message, contact) {
  const from = message.from;
  const senderName = contact?.profile?.name || "Farmer";
  const messageType = message.type;

  const farmer = await findOrCreateFarmer(from, senderName);

  let extractedText = "";
  let isVoice = false;

  if (messageType === "text") {
    extractedText = message.text?.body || "";
  } else if (messageType === "audio") {
    isVoice = true;
    const mediaId = message.audio?.id;
    const mimeType = message.audio?.mime_type || "audio/ogg";

    if (!mediaId) {
      await sendTextMessage(from, "Could not read that voice note. Please send it again.");
      return;
    }

    try {
      const { buffer, mimeType: downloadedMime } = await downloadMedia(mediaId);
      extractedText = await transcribeAudio(buffer, downloadedMime || mimeType);
    } catch (err) {
      console.error("[WhatsApp] Audio / Gemini transcribe error:", err);
      await sendTextMessage(
        from,
        "Could not transcribe that voice note right now. Please send your query or produce details as a text message."
      );
      return;
    }
  } else {
    await sendTextMessage(
      from,
      "🌾 *Welcome to KrishiSarthi!*\n\nYou can send:\n1. *Crop Queries & Farming Advice:* Ask anything about pest control, fertilizers, or weather.\n2. *Produce Listings:* Send item, quantity, price, and location (e.g. '50 Quintal Wheat at 2200/Qtl in Sitapur').\n3. *Voice Notes:* Speak naturally in Hindi or English."
    );
    return;
  }

  if (!String(extractedText).trim()) {
    await sendTextMessage(
      from,
      "Could not detect words in your message. Please try sending your query or produce details again."
    );
    return;
  }

  // Check if this looks like a produce listing intent
  let listing = null;
  if (appearsToBeListingIntent(extractedText)) {
    try {
      const rawListing = await extractListingFromText(extractedText);
      listing = parseListingJson(rawListing);
    } catch (err) {
      console.warn("[WhatsApp Webhook] extractListingFromText notice:", err.message);
    }
  }

  // If a complete listing is parsed, publish it to KrishiSarthi Local Market
  if (isCompleteListing(listing)) {
    try {
      if (mongoose.connection.readyState === 1) {
        await Listing.create({
          item: listing.item,
          qty: listing.qty,
          price: Number(listing.price),
          location: listing.location,
          farmerId: farmer?._id || "WHATSAPP-FARMER",
          phone: farmer?.phone || last10Digits(from),
          farmerName: farmer?.name || senderName,
          source: "whatsapp",
          rawMessage: extractedText,
        });
      }

      await sendTextMessage(
        from,
        `✅ *Listing Published on KrishiSarthi!*\n\n🌾 *Item:* ${listing.item}\n📦 *Quantity:* ${listing.qty}\n💰 *Price:* ₹${listing.price}\n📍 *Location:* ${listing.location}\n\nYour crop is now live on the KrishiSarthi Local Market under your WhatsApp number (+91 ${last10Digits(from)}).`
      );
      return;
    } catch (err) {
      console.error("[WhatsApp Webhook] Failed to save listing:", err);
    }
  }

  // Conversational Agricultural AI response via Gemini
  try {
    const aiReply = await chatWithAssistant(extractedText, "hi");
    const voicePrefix = isVoice ? `🎙️ *Voice Note Transcribed:* "${extractedText}"\n\n` : "";
    await sendTextMessage(from, `${voicePrefix}🌱 *KrishiSarthi Farm AI:*\n\n${aiReply}`);
  } catch (aiErr) {
    console.error("[WhatsApp Webhook] Gemini conversational reply failed:", aiErr);
    await sendTextMessage(
      from,
      "KrishiSarthi AI is currently processing high traffic. For instant assistance, please visit the KrishiSarthi web portal."
    );
  }
}

/**
 * Meta webhook verification endpoint (GET /webhook and GET /webhook/whatsapp)
 */
router.get(["/", "/webhook", "/webhook/whatsapp"], (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  console.log("WhatsApp GET /webhook verification attempt:", {
    mode,
    tokenPresent: Boolean(token),
  });

  if (mode === "subscribe" && token && VERIFY_TOKEN && token === VERIFY_TOKEN) {
    console.log("WhatsApp webhook successfully verified — returning challenge.");
    return res.status(200).send(challenge);
  }

  console.warn("WhatsApp webhook verification token mismatch or invalid mode.");
  return res.sendStatus(403);
});

async function handleIncomingPayload(body) {
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  if (!entries.length) {
    return;
  }

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];

      if (!messages.length) {
        continue;
      }

      for (const message of messages) {
        const contact =
          contacts.find((c) => c.wa_id === message.from) || contacts[0];
        if (!message?.from) continue;

        try {
          await processIncomingMessage(message, contact);
        } catch (err) {
          console.error("[WhatsApp Webhook] Message processing error:", err);
          try {
            await sendTextMessage(
              message.from,
              "KrishiSarthi experienced a temporary processing delay. Please send your message again."
            );
          } catch (sendErr) {
            console.error("Failed to send WhatsApp fallback reply:", sendErr);
          }
        }
      }
    }
  }
}

function ackMeta(res) {
  if (!res.headersSent) {
    res.status(200).send("EVENT_RECEIVED");
  }
}

/**
 * Meta webhook incoming events (POST /webhook and POST /webhook/whatsapp)
 * Acknowledges 200 EVENT_RECEIVED immediately per Meta specification,
 * then processes incoming messages asynchronously.
 */
router.post(["/", "/webhook", "/webhook/whatsapp"], (req, res) => {
  ackMeta(res);

  const payload = req.body || {};
  setImmediate(() => {
    handleIncomingPayload(payload).catch((err) => {
      console.error("[WhatsApp Webhook] Asynchronous processing error:", err);
    });
  });
});

export default router;
