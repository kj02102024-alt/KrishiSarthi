import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTestContext, demoAgent, resetCollections } from './helpers/setup.js';
import LogisticsBatch from '../models/LogisticsBatch.js';
import LogisticsParticipant from '../models/LogisticsParticipant.js';

let context;
let app;
before(async () => {
  context = await createTestContext();
  app = context.app;
});
after(async () => { if (context) await context.cleanup(); });
beforeEach(async () => resetCollections());

const batchBody = {
  origin: 'Sitapur', destination: 'Kanpur Mandi', vehicleType: 'Eicher 14ft',
  carrier: 'Regional Carrier', contact: '+91 9000000000', capacity: 100,
  cost: 5000, comparisonCost: 7000, schedule: '2026-12-20T08:00:00.000Z',
};

async function makeBatch(agent, overrides = {}) {
  const response = await agent.post('/api/logistics/batches').send({ ...batchBody, ...overrides });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.batch;
}

async function makeUser(role, suffix) {
  return demoAgent(app, { name: `${role} ${suffix}`, phone: `9876544${suffix}`.slice(-10), role });
}

async function owner() {
  return makeUser('Trader', '401');
}

test('persistent batches expose route, ownership, capacity, and paginated details', async () => {
  const creator = await owner();
  const consumer = await makeUser('Consumer', '402');
  assert.equal((await consumer.agent.post('/api/logistics/batches').send(batchBody)).status, 403);
  const batch = await makeBatch(creator.agent, { ownerId: 'untrusted' });
  assert.equal(batch.origin, 'Sitapur');
  assert.equal(batch.destination, 'Kanpur Mandi');
  assert.equal(batch.route, 'Sitapur → Kanpur Mandi');
  assert.equal(batch.ownerId, creator.user.id);
  assert.equal(batch.capacity, 100);
  assert.equal(batch.pooledQuantity, 0);
  assert.equal(batch.remainingCapacity, 100);
  assert.equal(batch.status, 'Scheduled');
  assert.ok(batch.id && batch._id && batch.batchId);

  const list = await creator.agent.get('/api/logistics/batches?origin=sitapur&page=1&limit=10');
  assert.equal(list.status, 200);
  assert.equal(list.body.batches.length, 1);
  assert.equal(list.body.pagination.total, 1);
  const detail = await creator.agent.get(`/api/logistics/batches/${batch.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.batch.id, batch.id);
  assert.deepEqual(detail.body.participants, []);
});

test('join uses requested crop and quantity and prevents duplicate participation', async () => {
  const creator = await owner();
  const farmer = await makeUser('Farmer', '403');
  const consumer = await makeUser('Consumer', '404');
  const batch = await makeBatch(creator.agent);
  assert.equal((await consumer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 10, crop: 'Wheat' })).status, 403);

  const joined = await farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 20, crop: 'Wheat' });
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  assert.equal(joined.body.participant.quantity, 20);
  assert.equal(joined.body.participant.crop, 'Wheat');
  assert.equal(joined.body.participant.userId, farmer.user.id);
  assert.equal(joined.body.participant.batchId, batch.id);
  assert.equal(joined.body.participant.phone, undefined);
  assert.equal(joined.body.batch.pooledQuantity, 20);
  assert.equal(joined.body.batch.remainingCapacity, 80);
  assert.ok(joined.body.participant.id && joined.body.participant._id);

  const duplicate = await farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 5, crop: 'Rice' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.code, 'DUPLICATE_PARTICIPATION');
  assert.equal((await LogisticsBatch.findById(batch.id)).pooledQuantity, 20);
  assert.equal(await LogisticsParticipant.countDocuments(), 1);

  const mine = await farmer.agent.get('/api/logistics/participations/mine');
  assert.equal(mine.body.participants.length, 1);
  assert.equal(mine.body.participants[0].userId, farmer.user.id);
  const detail = await farmer.agent.get(`/api/logistics/batches/${batch.id}`);
  assert.equal(detail.body.participants.length, 1);
  assert.equal(detail.body.participants[0].phone, undefined);
});

test('capacity updates reject overbooking and non-positive quantities', async () => {
  const creator = await owner();
  const first = await makeUser('Farmer', '405');
  const second = await makeUser('Farmer', '406');
  const batch = await makeBatch(creator.agent, { capacity: 50 });
  assert.equal((await first.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 0, crop: 'Wheat' })).status, 400);
  assert.equal((await first.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 40, crop: 'Wheat' })).status, 201);
  const full = await second.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 20, crop: 'Rice' });
  assert.equal(full.status, 409);
  assert.equal(full.body.code, 'CAPACITY_FULL');
  assert.equal((await LogisticsBatch.findById(batch.id)).pooledQuantity, 40);
  assert.equal(await LogisticsParticipant.countDocuments(), 1);
});

test('concurrent joins by different users never exceed batch capacity', async () => {
  const creator = await owner();
  const batch = await makeBatch(creator.agent, { capacity: 100 });
  const farmers = [];
  for (let index = 0; index < 6; index += 1) farmers.push(await makeUser('Farmer', `41${index}`));
  const attempts = await Promise.all(farmers.map(({ agent }) => agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 30, crop: 'Wheat' })));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 201, 201, 409, 409, 409]);
  assert.equal((await LogisticsBatch.findById(batch.id)).pooledQuantity, 90);
  assert.equal(await LogisticsParticipant.countDocuments({ batch: batch.id, status: 'Joined' }), 3);
});

test('concurrent joins by one user create only one participant and charge capacity once', async () => {
  const creator = await owner();
  const farmer = await makeUser('Farmer', '420');
  const batch = await makeBatch(creator.agent, { capacity: 100 });
  const attempts = await Promise.all(Array.from({ length: 5 }, () => farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 10, crop: 'Wheat' })));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 409, 409, 409, 409]);
  assert.equal((await LogisticsBatch.findById(batch.id)).pooledQuantity, 10);
  assert.equal(await LogisticsParticipant.countDocuments(), 1);
});

test('only the participant owner can cancel; capacity restoration and rejoin are safe', async () => {
  const creator = await owner();
  const farmer = await makeUser('Farmer', '421');
  const outsider = await makeUser('Farmer', '422');
  const batch = await makeBatch(creator.agent, { capacity: 50 });
  const joined = await farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 20, crop: 'Wheat' });
  const participant = joined.body.participant;
  assert.equal((await outsider.agent.delete(`/api/logistics/participants/${participant.id}`)).status, 403);

  const cancelled = await farmer.agent.delete(`/api/logistics/participants/${participant.id}`);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.participant.status, 'Cancelled');
  assert.equal(cancelled.body.batch.pooledQuantity, 0);
  assert.equal(cancelled.body.batch.remainingCapacity, 50);
  assert.equal((await farmer.agent.delete(`/api/logistics/participants/${participant.id}`)).status, 409);
  assert.equal((await LogisticsBatch.findById(batch.id)).pooledQuantity, 0);

  const rejoined = await farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 15, crop: 'Mustard' });
  assert.equal(rejoined.status, 201, JSON.stringify(rejoined.body));
  assert.equal(rejoined.body.participant.id, participant.id);
  assert.equal(rejoined.body.participant.crop, 'Mustard');
  assert.equal(rejoined.body.batch.pooledQuantity, 15);
  assert.equal(await LogisticsParticipant.countDocuments(), 1);
});

test('only the route owner can advance status and dispatched routes reject joins', async () => {
  const creator = await owner();
  const other = await makeUser('Trader', '423');
  const farmer = await makeUser('Farmer', '424');
  const batch = await makeBatch(creator.agent);
  assert.equal((await other.agent.patch(`/api/logistics/batches/${batch.id}/status`).send({ status: 'Loading Cargo' })).status, 403);
  assert.equal((await creator.agent.patch(`/api/logistics/batches/${batch.id}/status`).send({ status: 'Delivered' })).status, 409);
  assert.equal((await creator.agent.patch(`/api/logistics/batches/${batch.id}/status`).send({ status: 'Loading Cargo' })).status, 200);
  assert.equal((await creator.agent.patch(`/api/logistics/batches/${batch.id}/status`).send({ status: 'In Transit' })).status, 200);
  const join = await farmer.agent.post(`/api/logistics/batches/${batch.id}/join`).send({ quantity: 10, crop: 'Wheat' });
  assert.equal(join.status, 409);
  assert.equal(join.body.code, 'BATCH_NOT_OPEN');
});
