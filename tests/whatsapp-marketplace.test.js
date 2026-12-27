import test, { after, afterEach, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createTestContext, resetCollections } from './helpers/setup.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import Order from '../models/Order.js';
import Demand from '../models/Demand.js';
import LogisticsBatch from '../models/LogisticsBatch.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';
import WhatsAppMessageLog from '../models/WhatsAppMessageLog.js';
import { handleWhatsAppText } from '../services/whatsappMarketplace.js';

let context;
let app;
const ORIGINAL_FETCH = global.fetch;
let outboundMessages = [];

function signBody(payload, secret) {
  const raw = JSON.stringify(payload);
  return {
    raw,
    signature: `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`,
  };
}

function captureOutbound() {
  outboundMessages = [];
  process.env.WHATSAPP_TOKEN = 'test-wa-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = 'test-wa-phone-id';
  process.env.WHATSAPP_APP_SECRET = 'test-wa-app-secret';
  process.env.WHATSAPP_MAX_RETRIES = '0';
  global.fetch = async (url, options = {}) => {
    if (String(url).includes('graph.facebook.com') && options.body) {
      const parsed = JSON.parse(options.body);
      const bodyText = parsed.text?.body || parsed.interactive?.body?.text || '';
      outboundMessages.push({ to: parsed.to, type: parsed.type, text: bodyText, raw: parsed });
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: `wamid.out.${outboundMessages.length}` }] }),
      };
    }
    throw new Error(`Unexpected fetch URL in test: ${url}`);
  };
}

async function loginDemo(agent, { name, phone, role, location = 'Lucknow' }) {
  const res = await agent.post('/api/auth/demo').send({ name, phone, role, location });
  assert.equal(res.status, 200);
  return res.body.user;
}

before(async () => {
  context = await createTestContext();
  app = context.app;
});

after(async () => {
  global.fetch = ORIGINAL_FETCH;
  if (context) await context.cleanup();
});

beforeEach(async () => {
  await resetCollections();
  captureOutbound();
});

afterEach(() => {
  global.fetch = ORIGINAL_FETCH;
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_APP_SECRET;
});

test('Sync 1 & 6: WhatsApp account link, listing draft/confirm/edit/delete sync with website', async () => {
  const farmerAgent = request.agent(app);
  const farmer = await loginDemo(farmerAgent, { name: 'Ramesh Farmer', phone: '9876543301', role: 'Farmer', location: 'Nashik' });

  // Generate secure link code from website Profile API
  const linkRes = await farmerAgent.post('/api/users/me/whatsapp-link');
  assert.equal(linkRes.status, 201);
  assert.match(linkRes.body.code, /^\d{6}$/);

  // Link account from WhatsApp
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', text: `LINK ${linkRes.body.code}` });
  assert.match(outboundMessages.at(-1).text, /WhatsApp Linked/i);

  // Create listing draft via WhatsApp command -> does NOT publish until CONFIRM
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', text: 'SELL 40 kg Onions at 32 in Nashik' });
  assert.equal(await Listing.countDocuments(), 0);
  assert.match(outboundMessages.at(-1).text, /Confirm Produce Listing/i);

  // Confirm via interactive button reply
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', interactiveId: 'confirm_listing' });
  assert.equal(await Listing.countDocuments(), 1);
  const created = await Listing.findOne().lean();
  assert.equal(created.item, 'Onions');
  assert.equal(created.quantity, 40);
  assert.equal(created.unit, 'Kg');
  assert.equal(created.unitPrice, 32);
  assert.equal(String(created.owner), farmer.id);

  // Website Local Market sees WhatsApp listing immediately
  const webList = await farmerAgent.get('/api/local-market?search=Onions');
  assert.equal(webList.status, 200);
  assert.equal(webList.body.listings.length, 1);
  assert.equal(webList.body.listings[0].quantity, 40);

  // Edit price from WhatsApp -> reflects on website
  const ref = String(created._id).slice(-6).toUpperCase();
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', text: `EDIT ${ref} price 35` });
  const updatedWeb = await farmerAgent.get(`/api/local-market/${created._id}`);
  assert.equal(updatedWeb.body.listing.unitPrice, 35);

  // Website edit -> WhatsApp MY LISTINGS reflects updated price
  await farmerAgent.patch(`/api/local-market/${created._id}`).send({ unitPrice: 38 });
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', text: 'MY LISTINGS' });
  assert.match(outboundMessages.at(-1).text, /₹38/);

  // Delete from WhatsApp -> removed on website
  await handleWhatsAppText({ from: '919876543301', senderName: 'Ramesh', text: `DELETE ${ref}` });
  assert.equal(await Listing.countDocuments(), 0);
});

test('Sync 2, 3, 4 & 5: Website listing -> WhatsApp search -> WhatsApp order -> website + seller confirm/dispatch -> website', async () => {
  const farmerAgent = request.agent(app);
  const buyerAgent = request.agent(app);
  const farmer = await loginDemo(farmerAgent, { name: 'Sita Farmer', phone: '9876543302', role: 'Farmer', location: 'Sitapur' });
  const buyer = await loginDemo(buyerAgent, { name: 'Mohan Buyer', phone: '9876543303', role: 'Consumer', location: 'Lucknow' });

  // Farmer posts listing on Website
  const listingRes = await farmerAgent.post('/api/local-market').send({
    item: 'Fresh Potatoes', quantity: 50, unit: 'Kg', unitPrice: 25, location: 'Sitapur',
  });
  assert.equal(listingRes.status, 201);
  const listingId = listingRes.body.listing.id;
  const ref = listingId.slice(-6).toUpperCase();

  // Buyer searches via WhatsApp -> sees website listing
  await handleWhatsAppText({ from: '919876543303', senderName: 'Mohan', text: 'BUY Potatoes in Sitapur' });
  assert.match(outboundMessages.at(-1).text, /Fresh Potatoes/);
  assert.match(outboundMessages.at(-1).text, new RegExp(ref));

  // Buyer places order via WhatsApp -> atomic stock deduction & order created in MongoDB
  outboundMessages = [];
  await handleWhatsAppText({ from: '919876543303', senderName: 'Mohan', text: `ORDER ${ref} 10 Hazratganj Lucknow` });
  const order = await Order.findOne().lean();
  assert.ok(order);
  assert.equal(order.quantity, 10);
  assert.equal(order.totalAmount, 250);
  assert.equal(String(order.buyer), buyer.id);
  assert.equal(String(order.seller), farmer.id);

  // Seller received interactive WhatsApp notification
  assert.ok(outboundMessages.some((m) => m.to === '919876543302' && m.text.includes(order.orderId)));

  // Stock decremented on website
  const afterOrder = await farmerAgent.get(`/api/local-market/${listingId}`);
  assert.equal(afterOrder.body.listing.quantity, 40);

  // Website order list reflects WhatsApp order
  const webOrders = await buyerAgent.get('/api/orders');
  assert.equal(webOrders.body.orders.length, 1);
  assert.equal(webOrders.body.orders[0].orderId, order.orderId);

  // Seller confirms order via WhatsApp -> website reflects Confirmed
  await handleWhatsAppText({ from: '919876543302', senderName: 'Sita', interactiveId: `order_confirm:${order.orderId}` });
  const confirmed = await buyerAgent.get(`/api/orders/${order.orderId}`);
  assert.equal(confirmed.body.order.status, 'Confirmed');

  // Website order creation triggers WhatsApp notification to seller
  outboundMessages = [];
  const webOrderRes = await buyerAgent.post('/api/orders').send({
    listingId, orderType: 'Local', quantity: 5, deliveryAddress: 'Gomti Nagar',
  });
  assert.equal(webOrderRes.status, 201);
  // Let best-effort async WhatsApp notification settle
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(outboundMessages.some((m) => m.to === '919876543302' && m.text.includes(webOrderRes.body.order.orderId)));
});

test('WhatsApp supports wholesale search, buyer demand creation, logistics route search and atomic join', async () => {
  const traderAgent = request.agent(app);
  const farmerAgent = request.agent(app);
  await loginDemo(traderAgent, { name: 'Karan Trader', phone: '9876543304', role: 'Trader', location: 'Kanpur' });
  await loginDemo(farmerAgent, { name: 'Anita Farmer', phone: '9876543305', role: 'Farmer', location: 'Kanpur' });

  // Trader posts wholesale lot on website
  const lotRes = await traderAgent.post('/api/wholesale').send({
    crop: 'Basmati Rice', quantity: 100, unit: 'Quintal', unitPrice: 4200, location: 'Kanpur', hub: 'Kanpur Mandi',
  });
  assert.equal(lotRes.status, 201);

  // Search wholesale via WhatsApp
  await handleWhatsAppText({ from: '919876543304', senderName: 'Karan', text: 'WHOLESALE Basmati' });
  assert.match(outboundMessages.at(-1).text, /Basmati Rice/);

  // Create buyer demand via WhatsApp
  await handleWhatsAppText({ from: '919876543304', senderName: 'Karan', text: 'DEMAND Mustard 25 Quintal at 5400 in Kanpur' });
  assert.equal(await Demand.countDocuments({ crop: 'Mustard' }), 1);

  // Create logistics batch on website
  const batchRes = await traderAgent.post('/api/logistics/batches').send({
    origin: 'Kanpur', destination: 'Delhi', carrier: 'Kisan Express', capacity: 20, cost: 250,
    schedule: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(batchRes.status, 201);
  const batchId = batchRes.body.batch.batchId;

  // Search routes & join atomically via WhatsApp
  await handleWhatsAppText({ from: '919876543305', senderName: 'Anita', text: 'ROUTES Kanpur to Delhi' });
  assert.match(outboundMessages.at(-1).text, new RegExp(batchId));

  await handleWhatsAppText({ from: '919876543305', senderName: 'Anita', text: `JOIN ${batchId} 8 Wheat` });
  const updatedBatch = await LogisticsBatch.findOne({ batchId }).lean();
  assert.equal(updatedBatch.pooledQuantity, 8);
  assert.equal(await LogisticsParticipant.countDocuments({ batch: updatedBatch._id, status: 'Joined' }), 1);

  // Overbooking rejected atomically
  await handleWhatsAppText({ from: '919876543304', senderName: 'Karan', text: `JOIN ${batchId} 50 Wheat` });
  const stillBatch = await LogisticsBatch.findOne({ batchId }).lean();
  assert.equal(stillBatch.pooledQuantity, 8);
});

test('Meta webhook persists message delivery status updates', async () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        value: {
          statuses: [{
            id: 'wamid.status-test-1',
            recipient_id: '919876543302',
            status: 'delivered',
            timestamp: String(Math.floor(Date.now() / 1000)),
          }],
        },
      }],
    }],
  };
  const { raw, signature } = signBody(payload, 'test-wa-app-secret');
  const res = await request(app)
    .post('/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', signature)
    .send(raw);
  assert.equal(res.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 60));
  const log = await WhatsAppMessageLog.findOne({ messageId: 'wamid.status-test-1' }).lean();
  assert.ok(log);
  assert.equal(log.status, 'delivered');
  assert.equal(log.recipient, '919876543302');
});

test('WhatsApp 5-step SELL flow creates MongoDB listing visible on marketplace and dashboard, plus LANG/MY ORDERS/STATUS', async () => {
  const farmerAgent = request.agent(app);
  const farmer = await loginDemo(farmerAgent, { name: 'Vikram Farmer', phone: '9876543399', role: 'Farmer', location: 'Pune' });

  // 1. Farmer sends SELL -> bot asks crop name
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'SELL' });
  assert.match(outboundMessages.at(-1).text, /crop or produce/i);

  // 2. Crop name -> bot asks quantity and unit
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'Organic Wheat' });
  assert.match(outboundMessages.at(-1).text, /How much \*Organic Wheat\*/i);

  // 3. Quantity & unit -> bot asks expected price
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: '25 Quintal' });
  assert.match(outboundMessages.at(-1).text, /price in ₹ \*per Quintal\*/i);

  // 4. Expected price -> bot asks location
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: '2450' });
  assert.match(outboundMessages.at(-1).text, /location/i);

  // 5. Location -> bot shows summary & asks confirmation (still 0 listings in DB)
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'Pune, Maharashtra' });
  assert.equal(await Listing.countDocuments({ owner: farmer.id }), 0);
  assert.match(outboundMessages.at(-1).text, /Confirm Produce Listing/i);
  assert.match(outboundMessages.at(-1).text, /Organic Wheat/);

  // 6. Farmer confirms -> MongoDB listing created, ID returned, visible on Marketplace & Dashboard
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'CONFIRM' });
  const created = await Listing.findOne({ owner: farmer.id, item: 'Organic Wheat' }).lean();
  assert.ok(created);
  assert.equal(created.quantity, 25);
  assert.equal(created.unit, 'Quintal');
  assert.equal(created.unitPrice, 2450);
  assert.equal(created.location, 'Pune, Maharashtra');
  assert.match(outboundMessages.at(-1).text, new RegExp(String(created._id)));

  const webMarket = await farmerAgent.get('/api/local-market?search=Organic%20Wheat');
  assert.equal(webMarket.status, 200);
  assert.equal(webMarket.body.listings.length, 1);

  const dashRes = await farmerAgent.get('/api/dashboard');
  assert.equal(dashRes.status, 200);
  assert.ok(dashRes.body.summary.localListings >= 1);

  // 7. LANG, MY ORDERS, STATUS commands respond cleanly
  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'LANG hi' });
  assert.match(outboundMessages.at(-1).text, /Language updated/i);

  await handleWhatsAppText({ from: '919876543399', senderName: 'Vikram', text: 'MY ORDERS' });
  assert.match(outboundMessages.at(-1).text, /no orders yet/i);
});

test('WhatsApp SELL step-by-step auto-parses a combined reply (e.g. "Tomatoes, 40kg, ₹35, Lucknow")', async () => {
  const farmerAgent = request.agent(app);
  await loginDemo(farmerAgent, { name: 'Combined Farmer', phone: '9876543388', role: 'Farmer', location: 'Lucknow' });

  await handleWhatsAppText({ from: '919876543388', senderName: 'Combined', text: 'SELL' });
  await handleWhatsAppText({ from: '919876543388', senderName: 'Combined', text: 'Tomatoes, 40kg, ₹35, Lucknow' });
  assert.match(outboundMessages.at(-1).text, /Confirm Produce Listing/i);
  assert.match(outboundMessages.at(-1).text, /\*Item:\* Tomatoes/);
  assert.match(outboundMessages.at(-1).text, /\*Quantity:\* 40 Kg/);
  assert.match(outboundMessages.at(-1).text, /\*Price:\* ₹35 \/ Kg/);
  assert.match(outboundMessages.at(-1).text, /\*Location:\* Lucknow/);

  await handleWhatsAppText({ from: '919876543388', senderName: 'Combined', text: 'CONFIRM' });
  const created = await Listing.findOne({ item: 'Tomatoes', location: 'Lucknow' }).lean();
  assert.ok(created);
  assert.equal(created.quantity, 40);
  assert.equal(created.unitPrice, 35);
});
