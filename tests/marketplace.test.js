import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createTestContext, demoAgent, resetCollections } from './helpers/setup.js';

let context;
let app;

before(async () => {
  context = await createTestContext();
  app = context.app;
});
after(async () => {
  if (context) await context.cleanup();
});
beforeEach(async () => resetCollections());

const localBody = {
  item: 'Organic Tomato',
  description: 'Fresh harvest',
  quantity: 25,
  unit: 'Kg',
  unitPrice: 40,
  price: 40,
  location: 'Sitapur',
  imageUrl: 'https://images.example.test/tomato.jpg',
  availability: 'Available',
};

async function createLocal(agent, overrides = {}) {
  const response = await agent.post('/api/local-market').send({ ...localBody, ...overrides });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.listing;
}

test('local market enforces authentication and Farmer role and derives ownership', async () => {
  const anonymous = await request(app).post('/api/local-market').send(localBody);
  assert.equal(anonymous.status, 401);

  const { agent: consumer } = await demoAgent(app, {
    name: 'Consumer', phone: '9876543201', role: 'Consumer',
  });
  assert.equal((await consumer.post('/api/local-market').send(localBody)).status, 403);

  const { agent: farmer, user } = await demoAgent(app, {
    name: 'Farmer One', phone: '9876543202', role: 'Farmer',
  });
  const listing = await createLocal(farmer, { farmerId: 'attacker-selected-id', phone: '1000000000' });
  assert.equal(listing.item, localBody.item);
  assert.equal(listing.description, localBody.description);
  assert.equal(listing.quantity, 25);
  assert.equal(listing.unitPrice, 40);
  assert.equal(listing.price, 40);
  assert.equal(listing.ownerId, user.id);
  assert.equal(listing.farmerId, user.id);
  assert.equal(listing.sellerId, user.id);
  assert.ok(listing.id);
  assert.ok(listing._id);
  assert.equal(listing.phone, undefined);

  const browse = await request(app).get('/api/local-market?search=tomato&location=sitapur&minPrice=20&maxPrice=50&sort=price_asc&page=1&limit=10');
  assert.equal(browse.status, 200);
  assert.equal(browse.body.success, true);
  assert.equal(browse.body.listings.length, 1);
  assert.equal(browse.body.listings[0].phone, undefined);
  assert.deepEqual(browse.body.pagination, {
    page: 1, limit: 10, total: 1, totalPages: 1, hasNext: false, hasPrev: false,
  });
});

test('local listing detail, update, and delete enforce ownership', async () => {
  const { agent: owner } = await demoAgent(app, { name: 'Owner', phone: '9876543203', role: 'Farmer' });
  const { agent: other } = await demoAgent(app, { name: 'Other', phone: '9876543204', role: 'Farmer' });
  const listing = await createLocal(owner);

  const detail = await request(app).get(`/api/local-market/${listing.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.listing.id, listing.id);

  const denied = await other.patch(`/api/local-market/${listing.id}`).send({ unitPrice: 35 });
  assert.equal(denied.status, 403);
  assert.equal((await other.delete(`/api/local-market/${listing.id}`)).status, 403);

  const updated = await owner.patch(`/api/local-market/${listing.id}`).send({
    price: 36,
    quantity: 20,
    availability: 'Available',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.listing.unitPrice, 36);
  assert.equal(updated.body.listing.price, 36);
  assert.equal(updated.body.listing.quantity, 20);

  const removed = await owner.delete(`/api/local-market/${listing.id}`);
  assert.equal(removed.status, 200);
  assert.equal(removed.body.success, true);
  assert.equal((await request(app).get(`/api/local-market/${listing.id}`)).status, 404);
});

test('local listing validation rejects invalid quantities and image URLs', async () => {
  const { agent } = await demoAgent(app, { name: 'Validator', phone: '9876543205', role: 'Farmer' });
  assert.equal((await agent.post('/api/local-market').send({ ...localBody, quantity: -1 })).status, 400);
  assert.equal((await agent.post('/api/local-market').send({ ...localBody, imageUrl: 'javascript:alert(1)' })).status, 400);
});

test('wholesale lots support the complete authenticated CRUD contract', async () => {
  const { agent: trader, user } = await demoAgent(app, { name: 'Trader', phone: '9876543206', role: 'Trader' });
  const { agent: consumer } = await demoAgent(app, { name: 'Buyer', phone: '9876543207', role: 'Consumer' });
  const body = {
    crop: 'Sharbati Wheat', description: 'Clean and dry', quantity: 100,
    unit: 'Quintal', unitPrice: 2400, price: 2400, location: 'Sitapur',
    hub: 'Kanpur Grain Mandi', harvestDate: '2026-12-01', availability: 'Available',
    imageUrl: 'https://images.example.test/wheat.jpg',
  };
  assert.equal((await consumer.post('/api/wholesale').send(body)).status, 403);
  const created = await trader.post('/api/wholesale').send(body);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const lot = created.body.lot;
  assert.equal(lot.crop, body.crop);
  assert.equal(lot.item, body.crop);
  assert.equal(lot.quantity, 100);
  assert.equal(lot.unit, 'Quintal');
  assert.equal(lot.unitPrice, 2400);
  assert.equal(lot.hub, body.hub);
  assert.equal(lot.ownerId, user.id);
  assert.equal(lot.sellerId, user.id);
  assert.ok(lot.id && lot._id);

  const listed = await request(app).get('/api/wholesale?crop=wheat&hub=kanpur&page=1&limit=5');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.lots.length, 1);
  assert.equal(listed.body.pagination.total, 1);
  assert.equal((await request(app).get(`/api/wholesale/${lot.id}`)).body.lot.id, lot.id);

  const patched = await trader.patch(`/api/wholesale/${lot.id}`).send({ price: 2450, quantity: 90 });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.lot.unitPrice, 2450);
  assert.equal(patched.body.lot.quantity, 90);
  assert.equal((await trader.delete(`/api/wholesale/${lot.id}`)).status, 200);
  assert.equal((await request(app).get(`/api/wholesale/${lot.id}`)).status, 404);
});

test('legacy listings read stays compatible without exposing private contact data', async () => {
  const { agent } = await demoAgent(app, { name: 'Legacy Owner', phone: '9876543208', role: 'Farmer' });
  await createLocal(agent);
  const response = await request(app).get('/api/listings');
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.listings.length, 1);
  assert.equal(response.body.listings[0].unitPrice, 40);
  assert.equal(response.body.listings[0].phone, undefined);
});
