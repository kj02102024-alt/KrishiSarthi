import crypto from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import Demand from '../models/Demand.js';
import Order from '../models/Order.js';
import LogisticsBatch from '../models/LogisticsBatch.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';
import WhatsAppLinkCode from '../models/WhatsAppLinkCode.js';
import WhatsAppSession from '../models/WhatsAppSession.js';
import { createNotification } from '../utils/notifications.js';
import { PAYMENT_LABEL } from '../utils/orders.js';
import { serializeId } from '../utils/serializers.js';
import {
  sendInteractiveButtons,
  sendOrderConfirmation,
  sendOrderStatusUpdate,
  sendTextMessage,
} from './whatsappService.js';
import { chatWithAssistant, extractListingFromText } from './geminiService.js';

const ORDER_TRANSITIONS = {
  'Order Placed': ['Confirmed', 'Dispatched', 'Cancelled'],
  Confirmed: ['Dispatched', 'Cancelled'],
  Dispatched: ['In Transit'],
  'In Transit': ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

const VALID_UNITS = {
  kg: 'Kg',
  kilo: 'Kg',
  kilogram: 'Kg',
  kilograms: 'Kg',
  quintal: 'Quintal',
  quintals: 'Quintal',
  qtl: 'Quintal',
  ton: 'Tonne',
  tonne: 'Tonne',
  tonnes: 'Tonne',
  piece: 'Piece',
  pieces: 'Piece',
  litre: 'Litre',
  liter: 'Litre',
  l: 'Litre',
};

const SESSION_TTL_MS = 30 * 60 * 1000;
const SUPPORTED_LANGS = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  pb: 'ਪੰਜਾਬੀ (Punjabi)',
  pa: 'ਪੰਜਾਬੀ (Punjabi)',
  mr: 'मराठी (Marathi)',
  gu: 'ગુજરાતી (Gujarati)',
  bn: 'বাংলা (Bengali)',
  te: 'తెలుగు (Telugu)',
  ta: 'தமிழ் (Tamil)',
  kn: 'ಕನ್ನಡ (Kannada)',
};

function moneyRound(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function shortRef(id) {
  return String(id || '').slice(-6).toUpperCase();
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeUnit(raw, fallback = 'Kg') {
  const key = String(raw || '').trim().toLowerCase();
  return VALID_UNITS[key] || fallback;
}

function parseQtyAndUnit(rawQty, fallbackUnit = 'Kg') {
  const text = String(rawQty || '').trim();
  const match = text.match(/(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?/);
  if (!match) return { quantity: NaN, unit: fallbackUnit };
  const quantity = Number(match[1]);
  const unit = normalizeUnit(match[2], fallbackUnit);
  return { quantity, unit };
}

function parseListingJson(raw) {
  if (!raw) return null;
  let parsed;
  if (typeof raw === 'object') {
    parsed = raw;
  } else {
    const cleaned = String(raw).replace(/```json/gi, '').replace(/```/g, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) return null;
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  const { quantity, unit } = parseQtyAndUnit(parsed?.qty || parsed?.quantity, parsed?.unit || 'Kg');
  return {
    item: String(parsed?.item || '').trim().slice(0, 120),
    quantity,
    unit,
    qty: Number.isFinite(quantity) && quantity > 0 ? `${quantity} ${unit}` : String(parsed?.qty || '').trim(),
    unitPrice: Number(parsed?.unitPrice ?? parsed?.price),
    location: String(parsed?.location || '').trim().slice(0, 160),
  };
}

/** Deterministic fallback parser for structured listing commands without AI. */
export function parseListingCommand(text) {
  const value = String(text || '').trim();
  const match = value.match(
    /^(?:sell|list|bechna)\s+(\d+(?:\.\d+)?)\s*(kg|kilo|quintal|qtl|ton|tonne|tonnes|piece|litre|liter)?\s+(.+?)\s+(?:at|for|@|rs\.?|₹)\s*₹?\s*(\d+(?:\.\d+)?)(?:\s*(?:per|\/)\s*(?:kg|quintal|qtl|ton|tonne|unit|piece|litre))?\s+(?:in|at|from)\s+(.+)$/i,
  );
  if (!match) return null;
  const quantity = Number(match[1]);
  const unit = normalizeUnit(match[2], 'Kg');
  const item = match[3].trim().slice(0, 120);
  const unitPrice = Number(match[4]);
  const location = match[5].trim().slice(0, 160);
  if (!item || !location || !(quantity > 0) || !(unitPrice > 0)) return null;
  return {
    item,
    quantity,
    unit,
    qty: `${quantity} ${unit}`,
    unitPrice,
    location,
  };
}

function isCompleteListing(draft) {
  return Boolean(
    draft
    && draft.item && draft.item.length >= 2
    && Number.isFinite(draft.quantity) && draft.quantity > 0
    && draft.unit
    && Number.isFinite(draft.unitPrice) && draft.unitPrice > 0
    && draft.location && draft.location.length >= 2,
  );
}

function appearsToBeListingIntent(text) {
  const lower = String(text || '').toLowerCase();
  const keywords = [
    'sell', 'bechna', 'bechana', 'bechni', 'uplabdh', 'available', 'stock',
    'quintal', 'qtl', 'kg', 'kilo', 'ton', 'tonnes', 'rupees', 'rs', '₹', 'rate', 'bhav',
  ];
  return keywords.reduce((count, kw) => count + (lower.includes(kw) ? 1 : 0), 0) >= 2;
}

function dbReady() {
  return mongoose.connection.readyState === 1;
}

async function getSession(whatsappId) {
  if (!dbReady()) return null;
  return WhatsAppSession.findOne({ whatsappId });
}

async function setSession(whatsappId, phone, step, draft = {}, language = 'en') {
  if (!dbReady()) return null;
  return WhatsAppSession.findOneAndUpdate(
    { whatsappId },
    {
      $set: {
        phone,
        step,
        draft,
        language,
        expiryAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
}

async function clearSession(whatsappId) {
  if (!dbReady()) return;
  await WhatsAppSession.deleteOne({ whatsappId });
}

async function findOrCreateWhatsAppUser(whatsappId, profileName) {
  if (!dbReady()) return null;
  const phone = normalizePhone(whatsappId);
  let user = await User.findOne({
    $or: [{ whatsappId: String(whatsappId) }, ...(/^\d{10}$/.test(phone) ? [{ phone }] : [])],
  });
  if (!user) {
    if (!/^\d{10}$/.test(phone)) return null;
    user = await User.create({
      phone,
      whatsappId: String(whatsappId),
      whatsappLinked: true,
      whatsappLinkedAt: new Date(),
      name: profileName && profileName.trim().length >= 2 ? profileName.trim().slice(0, 80) : 'Farmer',
      role: 'Farmer',
      source: 'whatsapp',
    });
    return user;
  }
  let changed = false;
  if (!user.whatsappId) {
    user.whatsappId = String(whatsappId);
    user.whatsappLinked = true;
    user.whatsappLinkedAt = new Date();
    changed = true;
  }
  if (profileName && user.name === 'Farmer' && profileName.trim().length >= 2) {
    user.name = profileName.trim().slice(0, 80);
    changed = true;
  }
  if (changed) await user.save();
  return user;
}

async function findListingByShortRef(ref, { onlyOwner = null, includeWholesale = false } = {}) {
  const cleanRef = String(ref || '').trim().toUpperCase();
  if (!cleanRef) return null;

  const searchModel = async (Model, kind) => {
    const filter = onlyOwner ? { $or: [{ owner: onlyOwner }, { farmerId: onlyOwner }] } : {};
    if (/^[0-9A-F]{24}$/.test(cleanRef)) {
      const exact = await Model.findOne({ ...filter, _id: cleanRef });
      return exact ? { doc: exact, kind } : null;
    }
    const candidates = await Model.find(filter).sort({ createdAt: -1 }).limit(150);
    const match = candidates.find((candidate) => shortRef(candidate._id) === cleanRef);
    return match ? { doc: match, kind } : null;
  };

  const localMatch = await searchModel(Listing, 'Local');
  if (localMatch) return localMatch;
  if (includeWholesale) return searchModel(WholesaleLot, 'Wholesale');
  return null;
}

function menuText(user) {
  const role = user?.role || 'Farmer';
  return `🌾 *KrishiSarthi WhatsApp Marketplace*
Account: ${user?.name || 'Guest'} (${role})

*Commands:*
• *SELL* — List produce step-by-step (or: _SELL 50 kg wheat at 25 in Nashik_)
• *MY LISTINGS* — View your listings
• *EDIT <ref> price <n>* / *qty <n>* — Update listing
• *DELETE <ref>* — Remove listing
• *BUY <crop> [in <location>]* — Search local produce
• *WHOLESALE [crop]* — Browse bulk lots
• *ORDER <ref> <qty> [address]* — Place an order
• *MY ORDERS* / *STATUS <orderId>* — Track orders
• *CONFIRM / REJECT / DISPATCH / TRANSIT / DELIVER <orderId>*
• *DEMAND <crop> <qty> <unit> [at <rate>] [in <location>]*
• *DEMANDS* — Browse buyer requirements
• *ROUTES [origin] [to <dest>]* — Search freight batches
• *JOIN <batchId> <qty> <crop>* — Join shared freight
• *LANG <code>* — Language (en, hi, pb, mr, gu, bn, te, ta, kn)
• *LINK <code>* — Link your website account

Or ask any crop-care question!`;
}

async function sendMenu(from, user) {
  const text = menuText(user);
  return sendInteractiveButtons(from, text, [
    { id: 'cmd:buy', title: 'Browse Produce' },
    { id: 'cmd:sell', title: 'Sell Produce' },
    { id: 'cmd:orders', title: 'My Orders' },
  ]);
}

async function handleLinkAccount(from, code) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Your account could not be linked right now.');
    return;
  }
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    await sendTextMessage(from, 'Please send a valid 6-digit link code: *LINK 123456*. Generate one from your KrishiSarthi Profile page.');
    return;
  }
  const codeHash = crypto.createHash('sha256').update(cleanCode).digest('hex');
  const linkRecord = await WhatsAppLinkCode.findOneAndUpdate(
    { codeHash, used: false, expiryAt: { $gt: new Date() } },
    { $set: { used: true } },
    { returnDocument: 'after' },
  );
  if (!linkRecord) {
    await sendTextMessage(from, 'That link code is invalid or expired. Generate a new code from your Profile page on the KrishiSarthi website.');
    return;
  }
  const targetUser = await User.findById(linkRecord.user);
  if (!targetUser) {
    await sendTextMessage(from, 'Account not found. Please register on the KrishiSarthi website first.');
    return;
  }
  // Detach whatsappId from any auto-created placeholder account to preserve uniqueness.
  await User.updateMany(
    { _id: { $ne: targetUser._id }, whatsappId: String(from) },
    { $unset: { whatsappId: '' }, $set: { whatsappLinked: false } },
  );
  targetUser.whatsappId = String(from);
  targetUser.whatsappLinked = true;
  targetUser.whatsappLinkedAt = new Date();
  await targetUser.save();
  await clearSession(from);
  await sendTextMessage(
    from,
    `✅ *WhatsApp Linked!*\n\nYour WhatsApp is now securely connected to *${targetUser.name}* (${targetUser.role}).\nAll listings, orders, demands, and routes sync directly with the website.\n\nSend *MENU* to see all commands.`,
  );
}

async function promptListingConfirmation(from, phone, draft) {
  await setSession(from, phone, 'confirm_listing', draft);
  const summary = `📋 *Confirm Produce Listing*\n\n`
    + `🌾 *Item:* ${draft.item}\n`
    + `📦 *Quantity:* ${draft.quantity} ${draft.unit}\n`
    + `💰 *Price:* ₹${draft.unitPrice} / ${draft.unit}\n`
    + `📍 *Location:* ${draft.location}\n\n`
    + `Publish this listing to the KrishiSarthi marketplace?`;
  await sendInteractiveButtons(from, summary, [
    { id: 'confirm_listing', title: 'Confirm & Publish' },
    { id: 'cancel_listing', title: 'Cancel' },
  ]);
}

async function publishDraftListing(from, user, draft, rawMessage = '') {
  if (!dbReady()) {
    await sendTextMessage(from, 'The listing database is unavailable, so your listing could not be saved and was not published.');
    return;
  }
  if (!isCompleteListing(draft)) {
    await sendTextMessage(from, 'Listing details are incomplete. Please send *SELL* to start again.');
    await clearSession(from);
    return;
  }
  if (!user?._id) {
    await sendTextMessage(from, 'Your farmer record could not be verified, so the listing was not published.');
    return;
  }
  if (user.role !== 'Farmer') {
    await clearSession(from);
    await sendTextMessage(from, `Only Farmer accounts can publish Local Market listings. Your linked role is *${user.role}*.`);
    return;
  }
  const listing = await Listing.create({
    item: draft.item,
    quantity: draft.quantity,
    initialQuantity: draft.quantity,
    unit: draft.unit,
    unitPrice: draft.unitPrice,
    price: draft.unitPrice,
    qty: `${draft.quantity} ${draft.unit}`,
    location: draft.location,
    availability: 'Available',
    owner: user._id,
    farmerId: user._id,
    phone: user.phone,
    farmerName: user.name || 'Farmer',
    source: 'whatsapp',
    rawMessage: String(rawMessage || '').slice(0, 1000),
  });
  await clearSession(from);
  await sendTextMessage(
    from,
    `✅ *Listing Published on KrishiSarthi*\n\n`
      + `🆔 *Listing ID:* ${listing._id}\n`
      + `🔖 *Ref:* ${shortRef(listing._id)}\n`
      + `🌾 *Item:* ${listing.item}\n`
      + `📦 *Quantity:* ${listing.quantity} ${listing.unit}\n`
      + `💰 *Price:* ₹${listing.unitPrice} / ${listing.unit}\n`
      + `📍 *Location:* ${listing.location}\n\n`
      + `Saved in MongoDB and live on the website Local Market.\n`
      + `Manage anytime: *EDIT ${shortRef(listing._id)} price <rate>* or *DELETE ${shortRef(listing._id)}*.`,
  );
}

async function handleActiveSession(session, from, text, user) {
  const lower = text.trim().toLowerCase();
  if (lower === 'cancel' || lower === 'cancel_listing' || lower === 'no') {
    await clearSession(from);
    await sendTextMessage(from, 'Action cancelled. Nothing was published.');
    return true;
  }

  const draft = { ...(session.draft || {}) };
  if (session.step === 'confirm_listing') {
    if (lower === 'confirm' || lower === 'yes' || lower === 'confirm_listing' || lower === 'publish') {
      await publishDraftListing(from, user, draft, draft.rawMessage || '');
      return true;
    }
    await sendInteractiveButtons(from, 'Reply *CONFIRM* to publish this listing, or *CANCEL* to discard it.', [
      { id: 'confirm_listing', title: 'Confirm & Publish' },
      { id: 'cancel_listing', title: 'Cancel' },
    ]);
    return true;
  }

  if (session.step === 'listing_item') {
    const trimmed = text.trim();
    if (trimmed.length < 2) {
      await sendTextMessage(from, 'Please enter the crop or produce name (e.g. *Tomatoes*).');
      return true;
    }
    // If the farmer sends all details in one reply (e.g. "Tomatoes, 40kg, ₹35, Lucknow"), parse directly.
    const combinedMatch = trimmed.match(
      /^([^,₹0-9]+?)\s*[,\s]+(\d+(?:\.\d+)?)\s*(kg|kilo|quintal|qtl|ton|tonne|tonnes|piece|litre|liter)?\s*[,\s]+(?:at|for|@|rs\.?|₹)?\s*₹?\s*(\d+(?:\.\d+)?)\s*[,\s]+(?:in|at|from)?\s*([a-zA-Z\s]{2,})$/i,
    );
    let combinedDraft = parseListingCommand(`sell ${trimmed}`) || (combinedMatch ? {
      item: combinedMatch[1].trim().slice(0, 120),
      quantity: Number(combinedMatch[2]),
      unit: normalizeUnit(combinedMatch[3], 'Kg'),
      qty: `${Number(combinedMatch[2])} ${normalizeUnit(combinedMatch[3], 'Kg')}`,
      unitPrice: Number(combinedMatch[4]),
      location: combinedMatch[5].trim().slice(0, 160),
    } : null);
    if (!combinedDraft && appearsToBeListingIntent(trimmed)) {
      try {
        combinedDraft = parseListingJson(await extractListingFromText(trimmed));
      } catch {
        combinedDraft = null;
      }
    }
    if (isCompleteListing(combinedDraft)) {
      combinedDraft.rawMessage = trimmed;
      await promptListingConfirmation(from, session.phone, combinedDraft);
      return true;
    }
    draft.item = trimmed.slice(0, 120);
    await setSession(from, session.phone, 'listing_qty', draft);
    await sendTextMessage(from, `Great! How much *${draft.item}* do you have? Include unit (e.g. *50 Kg* or *10 Quintal*).`);
    return true;
  }

  if (session.step === 'listing_qty') {
    const { quantity, unit } = parseQtyAndUnit(text, 'Kg');
    if (!(quantity > 0)) {
      await sendTextMessage(from, 'Please enter a valid positive quantity with unit (e.g. *50 Kg* or *5 Quintal*).');
      return true;
    }
    draft.quantity = quantity;
    draft.unit = unit;
    draft.qty = `${quantity} ${unit}`;
    await setSession(from, session.phone, 'listing_price', draft);
    await sendTextMessage(from, `What is your price in ₹ *per ${unit}*? (e.g. *40*)`);
    return true;
  }

  if (session.step === 'listing_price') {
    const price = Number(String(text).replace(/[^0-9.]/g, ''));
    if (!(price > 0)) {
      await sendTextMessage(from, `Please enter a valid positive price per ${draft.unit || 'unit'} (e.g. *40*).`);
      return true;
    }
    draft.unitPrice = price;
    await setSession(from, session.phone, 'listing_location', draft);
    await sendTextMessage(from, 'Enter your village, town, or district location (e.g. *Nashik, Maharashtra*).');
    return true;
  }

  if (session.step === 'listing_location') {
    if (text.trim().length < 2) {
      await sendTextMessage(from, 'Please enter a valid location name.');
      return true;
    }
    draft.location = text.trim().slice(0, 160);
    await promptListingConfirmation(from, session.phone, draft);
    return true;
  }

  return false;
}

async function handleMyListings(from, user) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Could not load your listings.');
    return;
  }
  const listings = await Listing.find({ $or: [{ owner: user._id }, { farmerId: user._id }] })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();
  if (!listings.length) {
    await sendTextMessage(from, 'You have no Local Market listings yet. Send *SELL* to create one.');
    return;
  }
  const lines = listings.map((item) => (
    `• *[${shortRef(item._id)}]* ${item.item} — ${item.quantity ?? item.qty} ${item.unit || ''} · ₹${item.unitPrice ?? item.price}/${item.unit || 'unit'} · ${item.location} (${item.availability})`
  ));
  await sendTextMessage(
    from,
    `📦 *Your Listings*\n\n${lines.join('\n')}\n\nUpdate: *EDIT <ref> price <rate>* or *EDIT <ref> qty <amount>*\nRemove: *DELETE <ref>*`,
  );
}

async function handleEditListing(from, user, ref, field, rawValue) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Listing was not updated.');
    return;
  }
  const found = await findListingByShortRef(ref, { onlyOwner: user._id });
  if (!found) {
    await sendTextMessage(from, `Listing *${ref}* was not found in your account. Send *MY LISTINGS* to check refs.`);
    return;
  }
  const value = Number(rawValue);
  const key = String(field || '').toLowerCase();
  if (!Number.isFinite(value) || value < 0) {
    await sendTextMessage(from, 'Please provide a valid non-negative number.');
    return;
  }
  const doc = found.doc;
  if (key === 'price' || key === 'rate') {
    doc.unitPrice = value;
    doc.price = value;
  } else if (key === 'qty' || key === 'quantity') {
    doc.quantity = value;
    doc.qty = `${value} ${doc.unit || 'Kg'}`;
    doc.availability = value === 0 ? 'Sold Out' : 'Available';
  } else {
    await sendTextMessage(from, 'Specify *price* or *qty*. Example: *EDIT ABC123 price 35*');
    return;
  }
  await doc.save();
  await sendTextMessage(
    from,
    `✅ Updated *[${shortRef(doc._id)}]* ${doc.item}\nQty: ${doc.quantity} ${doc.unit} · Price: ₹${doc.unitPrice}/${doc.unit} · Status: ${doc.availability}`,
  );
}

async function handleDeleteListing(from, user, ref) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Listing was not deleted.');
    return;
  }
  const found = await findListingByShortRef(ref, { onlyOwner: user._id });
  if (!found) {
    await sendTextMessage(from, `Listing *${ref}* was not found in your account. Send *MY LISTINGS* to check refs.`);
    return;
  }
  await found.doc.deleteOne();
  await sendTextMessage(from, `🗑️ Removed listing *[${shortRef(found.doc._id)}]* (${found.doc.item}) from KrishiSarthi.`);
}

async function handleSearchProduce(from, query, kind = 'Local') {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Cannot search live listings right now.');
    return;
  }
  const raw = String(query || '').trim();
  const inSplit = raw.split(/\s+in\s+/i);
  const cropTerm = (inSplit[0] || '').trim();
  const locationTerm = (inSplit[1] || '').trim();

  const Model = kind === 'Wholesale' ? WholesaleLot : Listing;
  const nameField = kind === 'Wholesale' ? 'crop' : 'item';
  const filter = { availability: 'Available', quantity: { $gt: 0 } };
  if (cropTerm && cropTerm.toLowerCase() !== 'all') {
    filter[nameField] = new RegExp(escapeRegExp(cropTerm.slice(0, 80)), 'i');
  }
  if (locationTerm) {
    filter.location = new RegExp(escapeRegExp(locationTerm.slice(0, 80)), 'i');
  }
  const docs = await Model.find(filter).sort({ createdAt: -1 }).limit(6).lean();
  if (!docs.length) {
    await sendTextMessage(from, `No available ${kind.toLowerCase()} listings found${cropTerm ? ` for "${cropTerm}"` : ''}${locationTerm ? ` in "${locationTerm}"` : ''}.`);
    return;
  }
  const lines = docs.map((doc) => {
    const label = kind === 'Wholesale' ? doc.crop : doc.item;
    const unit = doc.unit || (kind === 'Wholesale' ? 'Quintal' : 'Kg');
    const hub = kind === 'Wholesale' && doc.hub ? ` · Hub: ${doc.hub}` : '';
    return `• *[${shortRef(doc._id)}]* ${label} — ${doc.quantity} ${unit} · ₹${doc.unitPrice ?? doc.price}/${unit} · ${doc.location}${hub}`;
  });
  await sendTextMessage(
    from,
    `🛒 *Available ${kind} Listings*\n\n${lines.join('\n')}\n\nTo order, reply:\n*ORDER <ref> <quantity> <delivery address>*`,
  );
}

async function handlePlaceOrder(from, user, ref, rawQty, address = '') {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Order was not placed.');
    return;
  }
  const quantity = Number(rawQty);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    await sendTextMessage(from, 'Please enter a valid positive quantity. Example: *ORDER ABC123 10 Lucknow*');
    return;
  }
  const found = await findListingByShortRef(ref, { includeWholesale: true });
  if (!found) {
    await sendTextMessage(from, `Listing *${ref}* not found. Send *BUY <crop>* or *WHOLESALE* to browse available refs.`);
    return;
  }
  const { doc: initial, kind } = found;
  const Model = kind === 'Wholesale' ? WholesaleLot : Listing;
  const sellerId = serializeId(initial.owner || initial.farmerId);
  if (!sellerId) {
    await sendTextMessage(from, 'This legacy listing has no verified seller and cannot be ordered yet.');
    return;
  }
  if (sellerId === serializeId(user)) {
    await sendTextMessage(from, 'You cannot place an order for your own listing.');
    return;
  }
  const unitPrice = Number(initial.unitPrice ?? initial.price);
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(Number(initial.quantity))) {
    await sendTextMessage(from, 'This listing requires a verified unit price and quantity before orders are enabled.');
    return;
  }
  const stockFilter = {
    _id: initial._id,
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
  if (!reserved) {
    await sendTextMessage(from, 'Insufficient stock or listing is no longer available. Your order was not placed.');
    return;
  }

  const seller = await User.findById(sellerId).select('name phone whatsappId').lean();
  const totalAmount = moneyRound(Number(reserved.unitPrice ?? reserved.price) * quantity);
  const unit = reserved.unit || (kind === 'Wholesale' ? 'Quintal' : 'Kg');
  const item = kind === 'Wholesale' ? reserved.crop : reserved.item;
  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  let order;
  try {
    order = await Order.create({
      orderId,
      buyer: user._id,
      seller: sellerId,
      listing: reserved._id,
      listingModel: kind === 'Wholesale' ? 'WholesaleLot' : 'Listing',
      buyerPhone: user.phone || '',
      buyerName: user.name || 'Buyer',
      sellerPhone: seller?.phone || reserved.phone || '',
      sellerName: seller?.name || reserved.farmerName || 'Seller',
      item,
      quantity,
      qty: `${quantity} ${unit}`,
      unit,
      unitPrice: Number(reserved.unitPrice ?? reserved.price),
      totalAmount,
      price: totalAmount,
      deliveryAddress: String(address || user.location || '').trim().slice(0, 500),
      orderType: kind,
      status: 'Order Placed',
      paymentLabel: PAYMENT_LABEL,
      timeline: [{ status: 'Order Placed', note: `Placed via WhatsApp · ${PAYMENT_LABEL}` }],
    });
  } catch (error) {
    await Model.updateOne({ _id: reserved._id }, [{
      $set: {
        quantity: { $add: ['$quantity', quantity] },
        availability: 'Available',
        updatedAt: '$$NOW',
      },
    }], { updatePipeline: true });
    throw error;
  }

  await createNotification({
    user: sellerId,
    type: 'order',
    title: `New order ${order.orderId}`,
    message: `${user.name} placed a WhatsApp ${kind.toLowerCase()} order for ${order.item} (${order.qty}).`,
    link: '#/orders',
  });

  await sendTextMessage(
    from,
    `✅ *Order Placed on KrishiSarthi*\n\n`
      + `📦 *Order ID:* ${order.orderId}\n`
      + `🌾 *Item:* ${order.item} (${order.qty})\n`
      + `💰 *Recorded Total:* ₹${order.totalAmount}\n`
      + `📍 *Delivery:* ${order.deliveryAddress || 'Confirm with seller'}\n\n`
      + `Payment is arranged directly between buyer and seller. Track anytime with *STATUS ${order.orderId}*.`,
  );

  // Notify seller over WhatsApp if reachable and different from buyer.
  const sellerTarget = seller?.whatsappId || seller?.phone || order.sellerPhone;
  if (sellerTarget && normalizePhone(sellerTarget) !== normalizePhone(from)) {
    await sendInteractiveButtons(
      sellerTarget,
      `🔔 *New Order ${order.orderId}*\n${order.item} (${order.qty}) — ₹${order.totalAmount}\nBuyer: ${order.buyerName}\n\nAccept or reject this order:`,
      [
        { id: `order_confirm:${order.orderId}`, title: 'Confirm Order' },
        { id: `order_reject:${order.orderId}`, title: 'Reject Order' },
      ],
    );
  }
}

async function handleOrderStatusCommand(from, user, orderRef, nextStatus, note = '') {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Order status was not changed.');
    return;
  }
  const order = await Order.findOne({ orderId: String(orderRef || '').trim().toUpperCase() });
  if (!order) {
    await sendTextMessage(from, `Order *${orderRef}* not found. Send *MY ORDERS* to view your order IDs.`);
    return;
  }
  const isBuyer = serializeId(order.buyer) === serializeId(user);
  const isSeller = serializeId(order.seller) === serializeId(user);
  if (!isBuyer && !isSeller) {
    await sendTextMessage(from, 'You are not authorized to update this order.');
    return;
  }
  if (!isSeller && nextStatus !== 'Cancelled') {
    await sendTextMessage(from, 'Only the seller can confirm, dispatch, or mark an order delivered.');
    return;
  }
  if (!ORDER_TRANSITIONS[order.status]?.includes(nextStatus)) {
    await sendTextMessage(from, `Cannot change order *${order.orderId}* from *${order.status}* to *${nextStatus}*.`);
    return;
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    {
      $set: { status: nextStatus },
      $push: { timeline: { status: nextStatus, note: note || `Updated to ${nextStatus} via WhatsApp`, timestamp: new Date() } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) {
    await sendTextMessage(from, 'Order status changed concurrently. Check *STATUS ' + order.orderId + '*.');
    return;
  }

  if (nextStatus === 'Cancelled' && order.listing) {
    const Model = order.orderType === 'Wholesale' ? WholesaleLot : Listing;
    await Model.updateOne({ _id: order.listing }, [{
      $set: {
        quantity: { $add: [{ $ifNull: ['$quantity', 0] }, order.quantity] },
        availability: 'Available',
        updatedAt: '$$NOW',
      },
    }], { updatePipeline: true });
  }

  const notifyUser = isBuyer && nextStatus === 'Cancelled' ? order.seller : order.buyer;
  await createNotification({
    user: notifyUser,
    type: 'order',
    title: `Order ${order.orderId} · ${nextStatus}`,
    message: `Order for ${order.item} moved to ${nextStatus} via WhatsApp.`,
    link: '#/orders',
  });

  await sendTextMessage(from, `✅ Order *${order.orderId}* is now *${nextStatus}*.`);
  if (isSeller) {
    await sendOrderStatusUpdate(updated, note || `Updated via WhatsApp`).catch(() => {});
  }
}

async function handleMyOrders(from, user) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Cannot load orders.');
    return;
  }
  const orders = await Order.find({ $or: [{ buyer: user._id }, { seller: user._id }] })
    .sort({ createdAt: -1 })
    .limit(8)
    .lean();
  if (!orders.length) {
    await sendTextMessage(from, 'You have no orders yet. Send *BUY <crop>* to browse available produce.');
    return;
  }
  const lines = orders.map((o) => {
    const role = serializeId(o.seller) === serializeId(user) ? 'SELL' : 'BUY';
    return `• *${o.orderId}* [${role}] ${o.item} (${o.qty}) · ₹${o.totalAmount ?? o.price} · *${o.status}*`;
  });
  await sendTextMessage(
    from,
    `📦 *Your Orders*\n\n${lines.join('\n')}\n\nCheck details: *STATUS <orderId>*\nSeller actions: *CONFIRM/REJECT/DISPATCH/TRANSIT/DELIVER <orderId>*`,
  );
}

async function handleOrderDetail(from, user, orderRef) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable.');
    return;
  }
  const order = await Order.findOne({ orderId: String(orderRef || '').trim().toUpperCase() }).lean();
  if (!order) {
    await sendTextMessage(from, `Order *${orderRef}* not found.`);
    return;
  }
  if (serializeId(order.buyer) !== serializeId(user) && serializeId(order.seller) !== serializeId(user)) {
    await sendTextMessage(from, 'You are not authorized to view this order.');
    return;
  }
  const history = (order.timeline || []).map((h) => `  - ${h.status}${h.note ? `: ${h.note}` : ''}`).join('\n');
  await sendTextMessage(
    from,
    `📦 *Order ${order.orderId}*\n`
      + `Item: ${order.item} (${order.qty})\n`
      + `Total: ₹${order.totalAmount ?? order.price}\n`
      + `Status: *${order.status}*\n`
      + `Delivery: ${order.deliveryAddress || '—'}\n\n`
      + `*Timeline:*\n${history || '  - Order Placed'}`,
  );
}

async function handleCreateDemand(from, user, body) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Demand was not saved.');
    return;
  }
  if (!['Consumer', 'Trader'].includes(user.role)) {
    await sendTextMessage(from, `Only Consumer/Retailer or Trader accounts can post buyer demands. Your role is *${user.role}*.`);
    return;
  }
  // DEMAND <crop> <qty> <unit> [at <rate>] [in <location>]
  const match = String(body || '').trim().match(
    /^(.+?)\s+(\d+(?:\.\d+)?)\s*(kg|kilo|quintal|qtl|ton|tonne|tonnes)?(?:\s+at\s+₹?\s*(\d+(?:\.\d+)?))?(?:\s+in\s+(.+))?$/i,
  );
  if (!match) {
    await sendTextMessage(from, 'Format: *DEMAND <crop> <qty> <unit> [at <targetRate>] [in <location>]*\nExample: *DEMAND Wheat 20 Quintal at 2400 in Kanpur*');
    return;
  }
  const crop = match[1].trim().slice(0, 120);
  const quantity = Number(match[2]);
  const unit = normalizeUnit(match[3], 'Quintal');
  const targetRate = match[4] ? Number(match[4]) : null;
  const location = (match[5] || user.location || '').trim().slice(0, 160);
  if (!location) {
    await sendTextMessage(from, 'Please include a delivery location: *DEMAND Wheat 20 Quintal at 2400 in Kanpur*');
    return;
  }
  const demand = await Demand.create({
    buyer: user._id,
    crop,
    quantity,
    unit,
    targetRate: Number.isFinite(targetRate) ? targetRate : null,
    location,
    status: 'Open',
  });
  await sendTextMessage(
    from,
    `✅ *Buyer Demand Published*\n\nRef: ${shortRef(demand._id)}\nCrop: ${demand.crop}\nQuantity: ${demand.quantity} ${demand.unit}\nTarget Rate: ${demand.targetRate === null ? 'Open to offers' : `₹${demand.targetRate}/${demand.unit}`}\nLocation: ${demand.location}`,
  );
}

async function handleListDemands(from) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable.');
    return;
  }
  const demands = await Demand.find({ status: 'Open' }).sort({ createdAt: -1 }).limit(6).lean();
  if (!demands.length) {
    await sendTextMessage(from, 'No open buyer demands currently recorded.');
    return;
  }
  const lines = demands.map((d) => (
    `• *[${shortRef(d._id)}]* ${d.crop} — ${d.quantity} ${d.unit} · Target: ${d.targetRate === null ? 'Open' : `₹${d.targetRate}/${d.unit}`} · ${d.location}`
  ));
  await sendTextMessage(from, `📢 *Open Buyer Demands*\n\n${lines.join('\n')}`);
}

async function handleSearchRoutes(from, query = '') {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable.');
    return;
  }
  const raw = String(query || '').trim();
  const filter = { status: { $in: ['Scheduled', 'Loading Cargo', 'In Transit'] } };
  if (raw) {
    const parts = raw.split(/\s+to\s+/i);
    if (parts[0]?.trim()) filter.origin = new RegExp(escapeRegExp(parts[0].trim().slice(0, 80)), 'i');
    if (parts[1]?.trim()) filter.destination = new RegExp(escapeRegExp(parts[1].trim().slice(0, 80)), 'i');
  }
  const batches = await LogisticsBatch.find(filter).sort({ schedule: 1 }).limit(6).lean();
  if (!batches.length) {
    await sendTextMessage(from, 'No active freight routes found matching that search.');
    return;
  }
  const lines = batches.map((b) => {
    const remaining = Math.max(0, Number(b.capacity) - Number(b.pooledQuantity || 0));
    return `• *${b.batchId}* ${b.origin} → ${b.destination}\n  ${remaining}/${b.capacity} Quintal left · ₹${b.cost}/Qtl · ${b.status}`;
  });
  await sendTextMessage(
    from,
    `🚚 *Active Freight Routes*\n\n${lines.join('\n')}\n\nJoin a Scheduled route: *JOIN <batchId> <qty> <crop>*`,
  );
}

async function handleJoinRoute(from, user, batchRef, rawQty, crop) {
  if (!dbReady()) {
    await sendTextMessage(from, 'Database unavailable. Participation was not booked.');
    return;
  }
  if (user.role !== 'Farmer') {
    await sendTextMessage(from, `Only Farmer accounts can join shared freight routes. Your role is *${user.role}*.`);
    return;
  }
  const quantity = Number(rawQty);
  const cleanCrop = String(crop || '').trim().slice(0, 120);
  if (!Number.isFinite(quantity) || quantity <= 0 || !cleanCrop) {
    await sendTextMessage(from, 'Format: *JOIN <batchId> <qty> <crop>*\nExample: *JOIN LOG-ABC 5 Wheat*');
    return;
  }
  const batchIdentity = await LogisticsBatch.findOne({ batchId: String(batchRef || '').trim().toUpperCase() });
  if (!batchIdentity) {
    await sendTextMessage(from, `Route *${batchRef}* not found. Send *ROUTES* to see available routes.`);
    return;
  }
  await LogisticsParticipant.init();
  const existing = await LogisticsParticipant.findOne({ batch: batchIdentity._id, user: user._id });
  if (existing?.status === 'Joined') {
    await sendTextMessage(from, `You have already joined route *${batchIdentity.batchId}*.`);
    return;
  }
  const batch = await LogisticsBatch.findOneAndUpdate(
    {
      _id: batchIdentity._id,
      status: 'Scheduled',
      $expr: { $lte: [{ $add: [{ $ifNull: ['$pooledQuantity', 0] }, quantity] }, '$capacity'] },
    },
    { $inc: { pooledQuantity: quantity }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!batch) {
    await sendTextMessage(from, 'Insufficient remaining capacity or route is no longer Scheduled. Nothing was booked.');
    return;
  }
  try {
    const details = {
      crop: cleanCrop,
      quantity,
      userName: user.name || 'Farmer',
      unit: 'Quintal',
      status: 'Joined',
      updatedAt: new Date(),
    };
    const history = { status: 'Joined', note: 'Capacity reserved via WhatsApp', timestamp: new Date() };
    let participant;
    if (existing) {
      participant = await LogisticsParticipant.findOneAndUpdate(
        { _id: existing._id, status: 'Cancelled' },
        { $set: details, $push: { statusHistory: history } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!participant) throw new Error('DUPLICATE');
    } else {
      participant = await LogisticsParticipant.create({
        ...details,
        bookingId: `BOOK-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        batch: batch._id,
        user: user._id,
        statusHistory: [history],
      });
    }
    const remaining = Math.max(0, Number(batch.capacity) - Number(batch.pooledQuantity || 0));
    await sendTextMessage(
      from,
      `✅ *Joined Freight Route*\n\nBooking: *${participant.bookingId}*\nRoute: ${batch.batchId} (${batch.origin} → ${batch.destination})\nYour Load: ${quantity} Quintal (${cleanCrop})\nRemaining Capacity: ${remaining} Quintal`,
    );
  } catch (error) {
    await LogisticsBatch.updateOne(
      { _id: batch._id, pooledQuantity: { $gte: quantity } },
      { $inc: { pooledQuantity: -quantity }, $set: { updatedAt: new Date() } },
    );
    if (error?.message === 'DUPLICATE' || error?.code === 11000) {
      await sendTextMessage(from, `You have already joined route *${batchIdentity.batchId}*.`);
      return;
    }
    throw error;
  }
}

export async function handleWhatsAppText({ from, senderName, text, interactiveId = '' }) {
  const cleanText = String(interactiveId || text || '').trim();
  const phone = normalizePhone(from);
  if (!cleanText) return;

  // Handle interactive order buttons directly.
  const buttonConfirm = cleanText.match(/^order_confirm:(.+)$/i);
  const buttonReject = cleanText.match(/^order_reject:(.+)$/i);
  if (buttonConfirm || buttonReject) {
    if (!dbReady()) {
      await sendTextMessage(from, 'Database unavailable.');
      return;
    }
    const user = await findOrCreateWhatsAppUser(from, senderName);
    if (!user) {
      await sendTextMessage(from, 'Could not verify your account.');
      return;
    }
    if (buttonConfirm) await handleOrderStatusCommand(from, user, buttonConfirm[1], 'Confirmed');
    else await handleOrderStatusCommand(from, user, buttonReject[1], 'Cancelled', 'Rejected by seller via WhatsApp');
    return;
  }

  // Account linking works even before a local WhatsApp user is created.
  const linkMatch = cleanText.match(/^link\s+(\d{6})$/i);
  if (linkMatch) {
    await handleLinkAccount(from, linkMatch[1]);
    return;
  }

  // Language selection command
  const langMatch = cleanText.match(/^lang(?:uage)?(?:\s+([a-z]{2}))?$/i);
  if (langMatch) {
    const code = (langMatch[1] || '').toLowerCase();
    if (!code || !SUPPORTED_LANGS[code]) {
      await sendTextMessage(
        from,
        '🌐 *Choose your language* by sending:\n*LANG <code>*\n\nSupported codes:\n• *en* English\n• *hi* हिन्दी\n• *pb* ਪੰਜਾਬੀ\n• *mr* मराठी\n• *gu* ગુજરાતી\n• *bn* বাংলা\n• *te* తెలుగు\n• *ta* தமிழ்\n• *kn* ಕನ್ನಡ',
      );
      return;
    }
    const normalizedLang = code === 'pa' ? 'pb' : code;
    if (dbReady()) {
      const user = await findOrCreateWhatsAppUser(from, senderName);
      if (user) {
        user.language = normalizedLang;
        await user.save();
      }
      await setSession(from, phone, 'idle', {}, normalizedLang);
    }
    await sendTextMessage(from, `✅ Language updated to *${SUPPORTED_LANGS[code]}*.`);
    return;
  }

  // Menu shortcuts
  if (/^(hi|hello|hey|namaste|menu|help|start)$/i.test(cleanText)) {
    const user = dbReady() ? await findOrCreateWhatsAppUser(from, senderName) : null;
    await sendMenu(from, user);
    return;
  }

  // Quick menu buttons
  if (cleanText === 'cmd:buy') {
    await handleSearchProduce(from, '', 'Local');
    return;
  }
  if (cleanText === 'cmd:sell') {
    if (!dbReady()) {
      await sendTextMessage(from, 'The listing database is unavailable, so your listing could not be saved.');
      return;
    }
    await setSession(from, phone, 'listing_item', {});
    await sendTextMessage(from, 'Let\'s list your produce! What crop or produce are you selling? (Reply *CANCEL* anytime)');
    return;
  }
  if (cleanText === 'cmd:orders') {
    if (!dbReady()) {
      await sendTextMessage(from, 'Database unavailable.');
      return;
    }
    const user = await findOrCreateWhatsAppUser(from, senderName);
    await handleMyOrders(from, user);
    return;
  }

  // Continue active multi-step session (e.g. conversational listing draft / confirmation).
  const activeSession = await getSession(from);
  if (activeSession && !/^(sell|buy|search|wholesale|my\s+listings|my\s+orders|edit|delete|remove|order|status|confirm\s+ord-|reject\s+ord-|cancel\s+ord-|dispatch\s+ord-|transit\s+ord-|deliver\s+ord-|demand|demands|routes|join)\b/i.test(cleanText)) {
    const user = await findOrCreateWhatsAppUser(from, senderName);
    const handled = await handleActiveSession(activeSession, from, cleanText, user);
    if (handled) return;
  }

  // Check if user wants to start a listing step-by-step
  if (/^sell$/i.test(cleanText)) {
    if (!dbReady()) {
      await sendTextMessage(from, 'The listing database is unavailable, so your listing could not be saved and was not published.');
      return;
    }
    await setSession(from, phone, 'listing_item', {});
    await sendTextMessage(from, 'Let\'s create your listing! Which crop or produce are you selling? (Reply *CANCEL* anytime)');
    return;
  }

  // Structured command routing (all require DB)
  const myListingsMatch = cleanText.match(/^my\s+listings?$/i);
  const editMatch = cleanText.match(/^edit\s+(\S+)\s+(price|rate|qty|quantity)\s+(\d+(?:\.\d+)?)$/i);
  const deleteMatch = cleanText.match(/^(?:delete|remove)\s+(\S+)$/i);
  const buyMatch = cleanText.match(/^(?:buy|search)(?:\s+(.+))?$/i);
  const wholesaleMatch = cleanText.match(/^wholesale(?:\s+(.+))?$/i);
  const orderMatch = cleanText.match(/^order\s+(\S+)\s+(\d+(?:\.\d+)?)(?:\s+(.+))?$/i);
  const myOrdersMatch = cleanText.match(/^my\s+orders?$/i);
  const statusMatch = cleanText.match(/^status\s+(\S+)$/i);
  const statusCmdMatch = cleanText.match(/^(confirm|accept|reject|cancel|dispatch|transit|deliver)\s+(ORD-[A-Z0-9-]+)$/i);
  const demandsListMatch = cleanText.match(/^demands?$/i);
  const demandCreateMatch = cleanText.match(/^demand\s+(.+)$/i);
  const routesMatch = cleanText.match(/^routes?(?:\s+(.+))?$/i);
  const joinMatch = cleanText.match(/^join\s+(\S+)\s+(\d+(?:\.\d+)?)\s+(.+)$/i);

  if (myListingsMatch || editMatch || deleteMatch || buyMatch || wholesaleMatch || orderMatch
    || myOrdersMatch || statusMatch || statusCmdMatch || demandsListMatch || demandCreateMatch
    || routesMatch || joinMatch) {
    if (!dbReady()) {
      await sendTextMessage(from, 'The marketplace database is temporarily unavailable. Nothing was changed; please try again shortly.');
      return;
    }
    const user = await findOrCreateWhatsAppUser(from, senderName);
    if (!user?._id) {
      await sendTextMessage(from, 'Could not verify your marketplace account. Please try again.');
      return;
    }

    if (myListingsMatch) return handleMyListings(from, user);
    if (editMatch) return handleEditListing(from, user, editMatch[1], editMatch[2], editMatch[3]);
    if (deleteMatch) return handleDeleteListing(from, user, deleteMatch[1]);
    if (buyMatch) return handleSearchProduce(from, buyMatch[1] || '', 'Local');
    if (wholesaleMatch) return handleSearchProduce(from, wholesaleMatch[1] || '', 'Wholesale');
    if (orderMatch) return handlePlaceOrder(from, user, orderMatch[1], orderMatch[2], orderMatch[3] || '');
    if (myOrdersMatch) return handleMyOrders(from, user);
    if (statusMatch) return handleOrderDetail(from, user, statusMatch[1]);
    if (statusCmdMatch) {
      const map = {
        confirm: 'Confirmed',
        accept: 'Confirmed',
        reject: 'Cancelled',
        cancel: 'Cancelled',
        dispatch: 'Dispatched',
        transit: 'In Transit',
        deliver: 'Delivered',
      };
      return handleOrderStatusCommand(from, user, statusCmdMatch[2], map[statusCmdMatch[1].toLowerCase()]);
    }
    if (demandsListMatch) return handleListDemands(from);
    if (demandCreateMatch) return handleCreateDemand(from, user, demandCreateMatch[1]);
    if (routesMatch) return handleSearchRoutes(from, routesMatch[1] || '');
    if (joinMatch) return handleJoinRoute(from, user, joinMatch[1], joinMatch[2], joinMatch[3]);
  }

  // Natural-language or structured listing creation -> draft + confirmation!
  const deterministicListing = parseListingCommand(cleanText);
  if (deterministicListing || appearsToBeListingIntent(cleanText)) {
    let draft = deterministicListing;
    if (!draft) {
      try {
        draft = parseListingJson(await extractListingFromText(cleanText));
      } catch (error) {
        const reason = error?.code === 'not_configured' ? 'not configured' : 'unavailable';
        await sendTextMessage(
          from,
          `AI listing extraction is ${reason}. Your listing was not published. Send *SELL* to list step-by-step.`,
        );
        return;
      }
    }
    if (!isCompleteListing(draft)) {
      await sendTextMessage(
        from,
        'The item, quantity, positive price per unit, and location could not all be verified. Your listing was not published. Send *SELL* to enter them step-by-step.',
      );
      return;
    }
    if (!dbReady()) {
      await sendTextMessage(
        from,
        'The listing database is unavailable, so your listing could not be saved and was not published. Please try again after the database connection is restored.',
      );
      return;
    }
    draft.rawMessage = cleanText;
    await promptListingConfirmation(from, phone, draft);
    return;
  }

  // General crop-care Q&A via Gemini (never invents marketplace data).
  const userLang = dbReady()
    ? ((await User.findOne({ $or: [{ whatsappId: String(from) }, ...(/^\d{10}$/.test(phone) ? [{ phone }] : [])] }).select('language').lean())?.language || 'en')
    : 'en';
  try {
    const aiReply = String(await chatWithAssistant(cleanText, userLang) || '').trim();
    if (!aiReply) {
      await sendTextMessage(from, 'The AI provider returned no answer. Send *MENU* to use marketplace commands.');
      return;
    }
    await sendTextMessage(from, `🌱 *KrishiSarthi AI:*\n\n${aiReply}`);
  } catch (error) {
    const reason = error?.code === 'not_configured' ? 'not configured' : 'temporarily unavailable';
    await sendTextMessage(
      from,
      `KrishiSarthi AI is ${reason}. No AI answer was generated. Send *MENU* to use marketplace commands.`,
    );
  }
}
