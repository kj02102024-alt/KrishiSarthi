import { Router } from "express";
import mongoose from "mongoose";
import Listing from "../models/Listing.js";
import Demand from "../models/Demand.js";
import Order from "../models/Order.js";
import LogisticsBatch from "../models/LogisticsBatch.js";
import {
  chatWithAssistant,
  isGeminiConfigured,
} from "../services/geminiService.js";

const router = Router();
const NON_AI_DATA = "[Non-AI application data]";
const NON_AI_NAVIGATION = "[Non-AI navigation help]";

function applicationDataError(message) {
  const error = new Error(message);
  error.code = "application_data_unavailable";
  return error;
}

function navigationReply(message) {
  const text = message.toLowerCase();
  if (/^(help|what can you do)[!?.\s]*$/i.test(message.trim())) {
    return `${NON_AI_NAVIGATION} Use Local Market for saved produce listings, Demands for buyer requirements, Logistics for saved transport bookings, and Orders for recorded order updates. This response has not used AI or retrieved live records.`;
  }

  const asksForNavigation = /\b(?:how|where|open|navigate|go to|kaise|kahan)\b|कैसे|कहाँ/i.test(text);
  if (!asksForNavigation) return null;

  if (/order/.test(text)) {
    return `${NON_AI_NAVIGATION} Open the Orders section to view the orders available to your account and their recorded status history. No order data was retrieved for this response.`;
  }
  if (/demand|requirement/.test(text)) {
    return `${NON_AI_NAVIGATION} Open the Demands section for buyer-requirement workflows. This response has not retrieved or inferred any current demands.`;
  }
  if (/logistics|freight|transport|route|truck|vehicle/.test(text)) {
    return `${NON_AI_NAVIGATION} Open Logistics for transport booking and freight-pool workflows. Carrier availability is confirmed only by a saved booking, not by this response.`;
  }
  if (/wholesale/.test(text)) {
    return `${NON_AI_NAVIGATION} Open Wholesale for wholesale-lot workflows. No listings or prices were generated for this response.`;
  }
  if (/listing|local market|sell/.test(text)) {
    return `${NON_AI_NAVIGATION} Open Local Market to view saved listings or use its listing workflow. Actual records and their database prices are shown there.`;
  }
  if (/mandi|price|rate|bhav/.test(text)) {
    return `${NON_AI_NAVIGATION} Open Mandi and check the source and timestamp on each price entry. This response has not retrieved live mandi prices.`;
  }
  return null;
}

function applicationDataKind(message) {
  const text = message.toLowerCase();
  if (/buyer demands?|current demands?|demand listings?|requirements? from buyers|show .*demands?/.test(text)) {
    return "demands";
  }
  if (/produce listings?|local market listings?|current listings?|show (?:current )?listings?|available produce/.test(text)) {
    return "listings";
  }
  if (/logistics bookings?|saved routes?|available routes?|freight routes?|available (?:trucks?|vehicles?)|carrier availability/.test(text)) {
    return "routes";
  }
  if (/my orders?|orders? (?:status|details)|status of .*order/.test(text)) {
    return "orders";
  }
  if (/mandi (?:prices?|rates?|bhav)|(?:current|today|latest|live) .*(?:prices?|rates?|bhav)/.test(text)) {
    return "live-prices";
  }
  return null;
}

async function latestListingsReply() {
  if (mongoose.connection.readyState !== 1) {
    throw applicationDataError("Saved listings are unavailable because MongoDB is disconnected");
  }

  let listings;
  try {
    listings = await Listing.find({})
      .sort({ createdAt: -1 })
      .limit(5)
      .maxTimeMS(2000)
      .lean();
  } catch {
    throw applicationDataError("Saved listings could not be read from MongoDB");
  }

  if (!listings.length) {
    return `${NON_AI_DATA} MongoDB contains no saved Local Market listings. No listings or prices have been generated.`;
  }

  const lines = listings.map((listing, index) => {
    const price = Number(listing.unitPrice ?? listing.price);
    const recordedPrice = Number.isFinite(price) ? `₹${price} per ${listing.unit || "recorded unit"}` : "price not available";
    const quantity = Number.isFinite(listing.quantity) ? `${listing.quantity} ${listing.unit || ""}` : (listing.qty || "quantity not migrated");
    return `${index + 1}. ${listing.item} — ${quantity}; ${recordedPrice}; ${listing.location}.`;
  });
  return `${NON_AI_DATA} Latest saved Local Market records from MongoDB:\n${lines.join("\n")}\nThese records do not independently confirm current stock or completion of a sale.`;
}

async function latestRoutesReply() {
  if (mongoose.connection.readyState !== 1) throw applicationDataError("Saved logistics routes are unavailable because MongoDB is disconnected");
  let batches;
  try {
    batches = await LogisticsBatch.find({ status: { $in: ["Scheduled", "Loading Cargo", "Ready for Dispatch"] } })
      .sort({ schedule: 1 }).limit(5).maxTimeMS(2000).lean();
  } catch {
    throw applicationDataError("Saved logistics routes could not be read from MongoDB");
  }
  if (!batches.length) return `${NON_AI_DATA} MongoDB contains no active saved freight routes. No vehicle availability has been generated.`;
  const lines = batches.map((batch, index) => {
    const remaining = Math.max(0, Number(batch.capacity) - Number(batch.pooledQuantity || 0));
    return `${index + 1}. ${batch.origin} → ${batch.destination}; ${remaining} Quintal remaining; scheduled ${new Date(batch.schedule).toISOString()}; recorded status ${batch.status}.`;
  });
  return `${NON_AI_DATA} Saved freight routes from MongoDB:\n${lines.join("\n")}\nThese are user-provided route records, not live GPS or independently verified carrier availability.`;
}

async function latestDemandsReply() {
  if (mongoose.connection.readyState !== 1) throw applicationDataError("Saved buyer demands are unavailable because MongoDB is disconnected");
  const demands = await Demand.find({ status: "Open" }).sort({ createdAt: -1 }).limit(5).maxTimeMS(2000).lean().catch(() => null);
  if (!demands) throw applicationDataError("Saved buyer demands could not be read from MongoDB");
  if (!demands.length) return `${NON_AI_DATA} MongoDB contains no open buyer demands. No requirements have been generated.`;
  const lines = demands.map((demand, index) => `${index + 1}. ${demand.crop} — ${demand.quantity} ${demand.unit}; target rate ${demand.targetRate === null ? "open to offers" : `₹${demand.targetRate}`}; delivery ${demand.location}.`);
  return `${NON_AI_DATA} Open buyer demands from MongoDB:\n${lines.join("\n")}`;
}

async function ownOrdersReply(user) {
  if (!user) throw applicationDataError("Sign in to view account-specific order status");
  if (mongoose.connection.readyState !== 1) throw applicationDataError("Orders are unavailable because MongoDB is disconnected");
  const orders = await Order.find({ $or: [{ buyer: user._id }, { seller: user._id }] }).sort({ createdAt: -1 }).limit(5).maxTimeMS(2000).lean().catch(() => null);
  if (!orders) throw applicationDataError("Orders could not be read from MongoDB");
  if (!orders.length) return `${NON_AI_DATA} Your account has no saved orders.`;
  return `${NON_AI_DATA} Your saved orders:\n${orders.map((order, index) => `${index + 1}. ${order.orderId}: ${order.item}; ${order.status}; total ₹${Number(order.totalAmount ?? order.price)}.`).join("\n")}`;
}

async function applicationDataReply(kind, user) {
  if (kind === "listings") return latestListingsReply();
  if (kind === "routes") return latestRoutesReply();
  if (kind === "demands") return latestDemandsReply();
  if (kind === "orders") return ownOrdersReply(user);
  if (kind === "live-prices") {
    throw applicationDataError("No verified live mandi-price source is configured");
  }
  return null;
}

function integrationErrorResponse(res, error, configured) {
  if (error?.code === "not_configured") {
    return res.status(503).json({
      success: false,
      error: "Gemini is not configured on the server",
      code: "not_configured",
      configured: false,
    });
  }

  const status = error?.code === "timeout" ? 504 : 502;
  return res.status(status).json({
    success: false,
    error: "Gemini could not provide a response",
    code: error?.code || "provider_error",
    configured,
  });
}

async function handleChat(req, res) {
  const configured = isGeminiConfigured();
  const { message, language } = req.body || {};
  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({
      success: false,
      error: "Message is required",
      code: "invalid_message",
      configured,
    });
  }
  if (message.length > 4000) {
    return res.status(400).json({
      success: false,
      error: "Message must be 4000 characters or fewer",
      code: "invalid_message",
      configured,
    });
  }

  const cleanMessage = message.trim();
  const navigation = navigationReply(cleanMessage);
  if (navigation) {
    return res.json({
      success: true,
      reply: navigation,
      source: "application-data",
      configured,
    });
  }

  const dataKind = applicationDataKind(cleanMessage);
  if (dataKind) {
    try {
      const reply = await applicationDataReply(dataKind, req.user);
      return res.json({
        success: true,
        reply,
        source: "application-data",
        configured,
      });
    } catch (error) {
      return res.status(503).json({
        success: false,
        error: error.message || "Saved application data is unavailable",
        code: "application_data_unavailable",
        configured,
      });
    }
  }

  if (!configured) {
    return integrationErrorResponse(res, { code: "not_configured" }, false);
  }

  try {
    const reply = String(await chatWithAssistant(cleanMessage, language)).trim();
    if (!reply) {
      return res.status(502).json({
        success: false,
        error: "Gemini returned an empty response",
        code: "empty_provider_response",
        configured: true,
      });
    }
    return res.json({
      success: true,
      reply,
      source: "gemini",
      configured: true,
    });
  } catch (error) {
    return integrationErrorResponse(res, error, true);
  }
}

// With the existing /api mount these become /api/chat and /api/ai/chat.
router.post(["/chat", "/ai/chat"], handleChat);

export default router;
