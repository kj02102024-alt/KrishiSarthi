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
after(async () => { if (context) await context.cleanup(); });
beforeEach(async () => resetCollections());

const demandBody = {
  crop: 'Tomato', quantity: 10, unit: 'Kg', targetRate: 50,
  location: 'Sitapur', deliveryDate: '2026-12-30', notes: 'Firm produce',
};

async function makeDemand(agent, overrides = {}) {
  const response = await agent.post('/api/demands').send({ ...demandBody, ...overrides });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.demand;
}

test('buyer demands have validated CRUD, ownership, and paginated browse', async () => {
  const { agent: buyer, user } = await demoAgent(app, { name: 'Buyer', phone: '9876543301', role: 'Consumer' });
  const { agent: farmer } = await demoAgent(app, { name: 'Farmer', phone: '9876543302', role: 'Farmer' });
  assert.equal((await farmer.post('/api/demands').send(demandBody)).status, 403);
  const demand = await makeDemand(buyer, { buyerId: 'not-trusted' });
  assert.equal(demand.crop, 'Tomato');
  assert.equal(demand.quantity, 10);
  assert.equal(demand.targetRate, 50);
  assert.equal(demand.buyerId, user.id);
  assert.ok(demand.id && demand._id);
  assert.equal(demand.phone, undefined);

  const listed = await request(app).get('/api/demands?crop=tom&page=1&limit=5');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.demands.length, 1);
  assert.equal(listed.body.pagination.total, 1);
  assert.equal((await request(app).get(`/api/demands/${demand.id}`)).body.demand.id, demand.id);

  assert.equal((await farmer.patch(`/api/demands/${demand.id}`).send({ quantity: 12 })).status, 403);
  const updated = await buyer.patch(`/api/demands/${demand.id}`).send({ quantity: 12, price: 48 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.demand.quantity, 12);
  assert.equal(updated.body.demand.targetRate, 48);
  assert.equal((await farmer.delete(`/api/demands/${demand.id}`)).status, 403);
  assert.equal((await buyer.delete(`/api/demands/${demand.id}`)).status, 200);
  assert.equal((await request(app).get(`/api/demands/${demand.id}`)).status, 404);
});

test('Farmers respond with quantity, proposedRate, and notes; duplicates are rejected', async () => {
  const { agent: buyer } = await demoAgent(app, { name: 'Demand Buyer', phone: '9876543303', role: 'Trader' });
  const { agent: farmer, user } = await demoAgent(app, { name: 'Supplier', phone: '9876543304', role: 'Farmer' });
  const { agent: consumer } = await demoAgent(app, { name: 'Consumer', phone: '9876543305', role: 'Consumer' });
  const demand = await makeDemand(buyer);

  assert.equal((await consumer.post(`/api/demands/${demand.id}/responses`).send({ quantity: 5, proposedRate: 45 })).status, 403);
  const created = await farmer.post(`/api/demands/${demand.id}/responses`).send({
    quantity: 5, proposedRate: 45, notes: 'Available this week',
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.response.quantity, 5);
  assert.equal(created.body.response.proposedRate, 45);
  assert.equal(created.body.response.notes, 'Available this week');
  assert.equal(created.body.response.farmerId, user.id);
  assert.equal(created.body.response.demandId, demand.id);
  assert.ok(created.body.response.id && created.body.response._id);

  const duplicate = await farmer.post(`/api/demands/${demand.id}/responses`).send({ quantity: 6, proposedRate: 46 });
  assert.equal(duplicate.status, 409);
  const responses = await buyer.get(`/api/demands/${demand.id}/responses`);
  assert.equal(responses.status, 200);
  assert.equal(responses.body.responses.length, 1);
  assert.equal(responses.body.responses[0].phone, undefined);
});

test('demand matches explain crop, quantity, rate, and location scoring', async () => {
  const { agent: buyer } = await demoAgent(app, { name: 'Match Buyer', phone: '9876543306', role: 'Consumer' });
  const { agent: farmer } = await demoAgent(app, { name: 'Match Farmer', phone: '9876543307', role: 'Farmer' });
  const demand = await makeDemand(buyer);
  const listing = await farmer.post('/api/local-market').send({
    item: 'Fresh Tomato', description: '', quantity: 20, unit: 'Kg', unitPrice: 45,
    location: 'Sitapur', availability: 'Available', imageUrl: '',
  });
  assert.equal(listing.status, 201);
  await farmer.post('/api/local-market').send({
    item: 'Tomato', quantity: 4, unit: 'Kg', unitPrice: 60,
    location: 'Lucknow', availability: 'Available',
  });

  const matches = await farmer.get(`/api/demands/${demand.id}/matches`);
  assert.equal(matches.status, 200);
  assert.equal(matches.body.success, true);
  assert.equal(matches.body.matches.length, 2);
  assert.equal(matches.body.matches[0].listing.id, listing.body.listing.id);
  assert.equal(matches.body.matches[0].score, 100);
  assert.deepEqual(matches.body.matches[0].matchedOn, ['crop', 'quantity', 'rate', 'location']);
  assert.ok(matches.body.matches[1].score < 100);
});

test('demand and response validation rejects non-positive quantities and rates', async () => {
  const { agent: buyer } = await demoAgent(app, { name: 'Valid Buyer', phone: '9876543308', role: 'Consumer' });
  const { agent: farmer } = await demoAgent(app, { name: 'Valid Farmer', phone: '9876543309', role: 'Farmer' });
  assert.equal((await buyer.post('/api/demands').send({ ...demandBody, quantity: 0 })).status, 400);
  const demand = await makeDemand(buyer);
  assert.equal((await farmer.post(`/api/demands/${demand.id}/responses`).send({ quantity: 0, proposedRate: 40 })).status, 400);
  assert.equal((await farmer.post(`/api/demands/${demand.id}/responses`).send({ quantity: 2, proposedRate: -1 })).status, 400);
});
