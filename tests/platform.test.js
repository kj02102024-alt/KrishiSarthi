import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import { createTestContext, demoAgent, resetCollections } from './helpers/setup.js';

let context;
let app;
before(async () => { context = await createTestContext(); app = context.app; });
after(async () => { if (context) await context.cleanup(); });
beforeEach(async () => resetCollections());

test('health, security headers, restricted CORS and public-only static hosting work', async () => {
  const health = await request(app).get('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.mongo, 'connected');
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.ok(health.headers['referrer-policy']);

  const home = await request(app).get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /KrishiSarthi/);
  for (const privatePath of ['/server.js', '/docs/AUDIT.md', '/.env', '/package.json']) {
    assert.equal((await request(app).get(privatePath)).status, 404, privatePath);
  }
  const allowed = await request(app).get('/health').set('Origin', 'http://localhost:3000');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
  const denied = await request(app).get('/health').set('Origin', 'https://attacker.example');
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('profile settings and activity belong to the authenticated user', async () => {
  const { agent, user } = await demoAgent(app, { name: 'Profile Farmer', phone: '9876543290', role: 'Farmer', language: 'hi', location: 'Sitapur' });
  assert.equal(user.language, 'hi');
  assert.equal(user.location, 'Sitapur');
  const me = await agent.get('/api/users/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, user.id);
  const updated = await agent.patch('/api/users/me').send({ name: 'Updated Farmer', language: 'mr', location: 'Lucknow', role: 'Trader', avatarUrl: 'https://images.example.test/avatar.jpg' });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.user.name, 'Updated Farmer');
  assert.equal(updated.body.user.language, 'mr');
  assert.equal(updated.body.user.role, 'Farmer');
  assert.equal(updated.body.user.avatarUrl, 'https://images.example.test/avatar.jpg');
  assert.equal((await agent.patch('/api/users/me').send({ avatarUrl: 'javascript:alert(1)' })).status, 400);

  await agent.post('/api/local-market').send({ item: 'Tomato', quantity: 10, unit: 'Kg', unitPrice: 30, location: 'Sitapur' });
  const activity = await agent.get('/api/users/me/activity');
  assert.equal(activity.status, 200, JSON.stringify(activity.body));
  assert.equal(activity.body.localListings.length, 1);
  assert.ok(Array.isArray(activity.body.wholesaleLots));
  assert.ok(Array.isArray(activity.body.demands));
  assert.ok(Array.isArray(activity.body.orders));
  assert.ok(Array.isArray(activity.body.participants));
});

test('mandi rates are clearly sample data without a configured provider', async () => {
  const response = await request(app).get('/api/mandi?search=wheat');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.success, true);
  assert.equal(response.body.source, 'sample');
  assert.equal(response.body.isLive, false);
  assert.ok(response.body.rates.length > 0);
  assert.ok(response.body.rates.every(rate => /wheat/i.test(rate.crop)));
  assert.ok(response.body.lastUpdated);
  assert.match(response.body.officialUrl, /^https:\/\//);
  assert.ok(response.body.rates[0].unitPrice > 0);
});

test('dashboard summaries and recent activity come from actual records', async () => {
  const { agent } = await demoAgent(app, { name: 'Dashboard Farmer', phone: '9876543291', role: 'Farmer' });
  await agent.post('/api/local-market').send({ item: 'Onion', quantity: 20, unit: 'Kg', unitPrice: 25, location: 'Sitapur' });
  await agent.post('/api/wholesale').send({ crop: 'Wheat', quantity: 100, unit: 'Quintal', unitPrice: 2200, location: 'Sitapur', hub: 'Kanpur' });
  await agent.post('/api/logistics/batches').send({ origin: 'Sitapur', destination: 'Kanpur', carrier: 'Test Carrier', vehicleType: 'Truck', capacity: 100, schedule: '2027-01-01T08:00:00.000Z', cost: 80 });
  const response = await agent.get('/api/dashboard');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.summary.localListings, 1);
  assert.equal(response.body.summary.wholesaleLots, 1);
  assert.equal(response.body.summary.activeRoutes, 1);
  assert.equal(response.body.summary.openDemands, 0);
  assert.ok(Array.isArray(response.body.recentOrders));
  assert.ok(Array.isArray(response.body.activities));
});

test('notifications are private and only their owner can mark them read', async () => {
  const { agent, user } = await demoAgent(app, { name: 'Notify User', phone: '9876543292', role: 'Consumer' });
  const { agent: other } = await demoAgent(app, { name: 'Other User', phone: '9876543293', role: 'Consumer' });
  const inserted = await mongoose.connection.db.collection('notifications').insertOne({ user: new mongoose.Types.ObjectId(user.id), title: 'Test notice', message: 'Private message', read: false, createdAt: new Date(), updatedAt: new Date() });
  await mongoose.connection.db.collection('notifications').insertOne({ user: new mongoose.Types.ObjectId(), title: 'Other notice', message: 'Not visible', read: false, createdAt: new Date(), updatedAt: new Date() });
  const listed = await agent.get('/api/notifications');
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal(listed.body.notifications.length, 1);
  assert.equal(listed.body.unreadCount, 1);
  const id = inserted.insertedId.toString();
  assert.equal((await other.patch(`/api/notifications/${id}/read`)).status, 404);
  const read = await agent.patch(`/api/notifications/${id}/read`);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.notification.read, true);
  assert.equal((await agent.get('/api/notifications')).body.unreadCount, 0);
});

test('a low configured rate limit returns 429 instead of allowing unlimited API use', async () => {
  const { createApp } = await import('../app.js');
  const limited = createApp({ env: { ...process.env, RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW_MS: '60000' } });
  assert.equal((await request(limited).get('/api/config/public')).status, 200);
  assert.equal((await request(limited).get('/api/config/public')).status, 200);
  const third = await request(limited).get('/api/config/public');
  assert.equal(third.status, 429);
  assert.equal(third.body.code, 'RATE_LIMITED');
});
