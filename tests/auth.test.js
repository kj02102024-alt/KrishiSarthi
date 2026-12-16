import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createTestContext, resetCollections } from './helpers/setup.js';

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

test('demo auth issues a signed HTTP-only session, restores it, and logs out', async () => {
  const agent = request.agent(app);
  const login = await agent.post('/api/auth/demo').send({
    name: 'Asha Farmer',
    phone: '9876543210',
    role: 'Farmer',
  });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);
  assert.equal(login.body.authenticated, true);
  assert.equal(login.body.mode, 'demo');
  assert.equal(login.body.user.name, 'Asha Farmer');
  assert.equal(login.body.user.role, 'Farmer');
  assert.ok(login.body.user.id);
  const cookie = login.headers['set-cookie']?.[0] || '';
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);

  const restored = await agent.get('/api/auth/session');
  assert.equal(restored.status, 200);
  assert.equal(restored.body.authenticated, true);
  assert.equal(restored.body.user.id, login.body.user.id);
  assert.equal(restored.body.user.phone, '9876543210');

  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 200);
  assert.equal(logout.body.success, true);
  const signedOut = await agent.get('/api/auth/session');
  assert.equal(signedOut.body.authenticated, false);
  assert.equal(signedOut.body.user, null);
});

test('demo auth is unavailable in production and rejects invalid roles', async () => {
  const { createApp } = await import('../app.js');
  const production = request(createApp({
    env: { ...process.env, NODE_ENV: 'production', DEMO_AUTH_ENABLED: 'true' },
  }));
  const disabled = await production.post('/api/auth/demo').send({
    name: 'Production Demo', phone: '9876543210', role: 'Farmer',
  });
  assert.equal(disabled.status, 404);

  const invalid = await request(app).post('/api/auth/demo').send({
    name: 'Bad Role', phone: '9876543210', role: 'Administrator',
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.success, false);
});

test('a tampered session cookie cannot restore an identity', async () => {
  const login = await request(app).post('/api/auth/demo').send({
    name: 'Cookie User', phone: '9876543211', role: 'Consumer',
  });
  const rawCookie = login.headers['set-cookie'][0].split(';')[0];
  const response = await request(app)
    .get('/api/auth/session')
    .set('Cookie', `${rawCookie}tampered`);
  assert.equal(response.status, 200);
  assert.equal(response.body.authenticated, false);
});

test('Firebase auth verifies the ID token and derives the user server-side', async () => {
  const { createApp } = await import('../app.js');
  let receivedToken;
  const firebaseApp = createApp({
    env: process.env,
    verifyFirebaseToken: async (token) => {
      receivedToken = token;
      return {
        uid: 'firebase-uid-1',
        phone_number: '+919876543212',
        name: 'Verified Firebase User',
        role: 'Trader',
      };
    },
  });
  const agent = request.agent(firebaseApp);
  const login = await agent.post('/api/auth/firebase').send({
    idToken: 'real-token-from-client',
    role: 'Farmer',
    name: 'Untrusted Client Name',
  });
  assert.equal(login.status, 200);
  assert.equal(receivedToken, 'real-token-from-client');
  assert.equal(login.body.mode, 'firebase');
  assert.equal(login.body.user.firebaseUid, 'firebase-uid-1');
  assert.equal(login.body.user.role, 'Trader');
  assert.equal(login.body.user.name, 'Verified Firebase User');
  assert.equal(login.body.user.phone, '9876543212');

  const restored = await agent.get('/api/auth/session');
  assert.equal(restored.body.user.id, login.body.user.id);
  assert.equal(restored.body.mode, 'firebase');
});

test('Firebase auth fails closed when Admin credentials are not configured', async () => {
  const response = await request(app).post('/api/auth/firebase').send({ idToken: 'token' });
  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
  assert.equal(response.body.code, 'FIREBASE_NOT_CONFIGURED');
});

test('public config exposes feature state but no Admin credentials', async () => {
  const response = await request(app).get('/api/config/public');
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.demoAuthEnabled, true);
  assert.equal(response.body.firebase.configured, false);
  assert.equal(response.body.payments.online, false);
  assert.match(response.body.payments.label, /no online payment collected/i);
  assert.equal(JSON.stringify(response.body).includes('PRIVATE_KEY'), false);
});
