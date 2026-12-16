import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, demoAgent, resetCollections } from './helpers/setup.js';
import Listing from '../models/Listing.js';
import Order from '../models/Order.js';

let context;
let app;
before(async () => {
  context = await createTestContext();
  app = context.app;
});
after(async () => { if (context) await context.cleanup(); });
beforeEach(async () => resetCollections());

async function users() {
  const seller = await demoAgent(app, { name: 'Seller', phone: '9876543401', role: 'Farmer' });
  const buyer = await demoAgent(app, { name: 'Buyer', phone: '9876543402', role: 'Consumer' });
  return { seller, buyer };
}

async function localListing(agent, quantity = 10, unitPrice = 40) {
  const response = await agent.post('/api/local-market').send({
    item: 'Potato', description: 'Fresh', quantity, unit: 'Kg', unitPrice,
    location: 'Sitapur', availability: 'Available', imageUrl: '',
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.listing;
}

test('order creation derives parties and prices from a local listing and decrements stock', async () => {
  const { seller, buyer } = await users();
  const listing = await localListing(seller.agent);
  const response = await buyer.agent.post('/api/orders').send({
    listingId: listing.id,
    orderType: 'Local',
    quantity: 2.5,
    deliveryAddress: '12 Market Road',
    buyerId: 'attacker-id', sellerId: 'attacker-id', unitPrice: 0.01, totalAmount: 0.01,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const order = response.body.order;
  assert.equal(order.buyerId, buyer.user.id);
  assert.equal(order.sellerId, seller.user.id);
  assert.equal(order.listingId, listing.id);
  assert.equal(order.quantity, 2.5);
  assert.equal(order.unitPrice, 40);
  assert.equal(order.totalAmount, 100);
  assert.equal(order.price, 100);
  assert.equal(order.deliveryAddress, '12 Market Road');
  assert.equal(order.orderType, 'Local');
  assert.equal(order.payment.online, false);
  assert.equal(order.payment.collected, false);
  assert.match(order.payment.label, /Demo order confirmation — no online payment collected/);
  assert.ok(order.id && order._id && order.orderId);
  assert.equal(order.status, 'Order Placed');

  const stored = await Listing.findById(listing.id).lean();
  assert.equal(stored.quantity, 7.5);
  assert.equal(stored.availability, 'Available');
});

test('wholesale orders use the lot rate per Quintal', async () => {
  const { seller, buyer } = await users();
  const lotResponse = await seller.agent.post('/api/wholesale').send({
    crop: 'Wheat', description: '', quantity: 8, unit: 'Quintal', unitPrice: 2400,
    location: 'Sitapur', hub: 'Kanpur Mandi', harvestDate: '2026-12-01', availability: 'Available',
  });
  const response = await buyer.agent.post('/api/orders').send({
    listingId: lotResponse.body.lot.id, orderType: 'Wholesale', quantity: 2, deliveryAddress: 'Hub 4',
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  assert.equal(response.body.order.unitPrice, 2400);
  assert.equal(response.body.order.totalAmount, 4800);
  assert.equal(response.body.order.unit, 'Quintal');
});

test('self-purchase, invalid quantities, and overselling are rejected without stock loss', async () => {
  const { seller, buyer } = await users();
  const listing = await localListing(seller.agent, 3);
  const self = await seller.agent.post('/api/orders').send({ listingId: listing.id, orderType: 'Local', quantity: 1 });
  assert.equal(self.status, 409);
  assert.equal((await buyer.agent.post('/api/orders').send({ listingId: listing.id, orderType: 'Local', quantity: 0 })).status, 400);
  const tooMany = await buyer.agent.post('/api/orders').send({ listingId: listing.id, orderType: 'Local', quantity: 4 });
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.code, 'INSUFFICIENT_AVAILABILITY');
  assert.equal((await Listing.findById(listing.id)).quantity, 3);
  assert.equal(await Order.countDocuments(), 0);
});

test('concurrent orders cannot oversell limited inventory', async () => {
  const { seller, buyer } = await users();
  const listing = await localListing(seller.agent, 10);
  const attempts = await Promise.all([1, 2, 3].map(() => buyer.agent.post('/api/orders').send({
    listingId: listing.id, orderType: 'Local', quantity: 4, deliveryAddress: 'Concurrent test',
  })));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 201, 409]);
  const stored = await Listing.findById(listing.id).lean();
  assert.equal(stored.quantity, 2);
  assert.equal(await Order.countDocuments(), 2);
  const total = attempts.filter((response) => response.status === 201)
    .reduce((sum, response) => sum + response.body.order.totalAmount, 0);
  assert.equal(total, 320);
});

test('order reads and legal status transitions are restricted to buyer and seller', async () => {
  const { seller, buyer } = await users();
  const outsider = await demoAgent(app, { name: 'Outsider', phone: '9876543403', role: 'Consumer' });
  const listing = await localListing(seller.agent);
  const created = await buyer.agent.post('/api/orders').send({ listingId: listing.id, orderType: 'Local', quantity: 1 });
  const order = created.body.order;

  assert.equal((await outsider.agent.get(`/api/orders/${order.id}`)).status, 403);
  assert.equal((await outsider.agent.patch(`/api/orders/${order.id}/status`).send({ status: 'Confirmed' })).status, 403);
  assert.equal((await buyer.agent.patch(`/api/orders/${order.id}/status`).send({ status: 'Dispatched' })).status, 403);
  assert.equal((await seller.agent.patch(`/api/orders/${order.id}`).send({ status: 'Delivered' })).status, 409);

  for (const [index, status] of ['Confirmed', 'Dispatched', 'In Transit', 'Delivered'].entries()) {
    const path = index % 2 === 0 ? `/api/orders/${order.id}` : `/api/orders/${order.id}/status`;
    const response = await seller.agent.patch(path).send({ status, note: `Moved to ${status}` });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.order.status, status);
  }
  assert.equal((await seller.agent.patch(`/api/orders/${order.id}`).send({ status: 'Order Placed' })).status, 409);

  const buyerOrders = await buyer.agent.get('/api/orders?page=1&limit=10');
  const sellerOrders = await seller.agent.get('/api/orders');
  const outsiderOrders = await outsider.agent.get('/api/orders');
  assert.equal(buyerOrders.body.orders.length, 1);
  assert.equal(sellerOrders.body.orders.length, 1);
  assert.equal(outsiderOrders.body.orders.length, 0);
  assert.equal(buyerOrders.body.pagination.total, 1);
  assert.equal(buyerOrders.body.orders[0].statusHistory.length, 5);
});

test('cancelling an open order restores availability exactly once', async () => {
  const { seller, buyer } = await users();
  const listing = await localListing(seller.agent, 1);
  const created = await buyer.agent.post('/api/orders').send({ listingId: listing.id, orderType: 'Local', quantity: 1 });
  const order = created.body.order;
  assert.equal((await Listing.findById(listing.id)).availability, 'Sold Out');

  const cancelled = await buyer.agent.patch(`/api/orders/${order.id}/status`).send({ status: 'Cancelled', note: 'Changed mind' });
  assert.equal(cancelled.status, 200);
  const restored = await Listing.findById(listing.id).lean();
  assert.equal(restored.quantity, 1);
  assert.equal(restored.availability, 'Available');

  const repeated = await buyer.agent.patch(`/api/orders/${order.id}`).send({ status: 'Cancelled' });
  assert.equal(repeated.status, 409);
  assert.equal((await Listing.findById(listing.id)).quantity, 1);
  assert.equal((await mongoose.connection.db.collection('orders').findOne({ _id: new mongoose.Types.ObjectId(order.id) })).status, 'Cancelled');
});
