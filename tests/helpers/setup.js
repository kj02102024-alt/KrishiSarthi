import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

export async function createTestContext(options = {}) {
  process.env.NODE_ENV = 'test';
  process.env.DEMO_AUTH_ENABLED = 'true';
  process.env.SESSION_SECRET = 'test-only-session-secret-with-at-least-32-characters';
  process.env.CORS_ORIGINS = 'http://localhost:3000';

  const mongo = await MongoMemoryServer.create({
    instance: { dbName: `krishisarthi_test_${Date.now()}`, launchTimeout: 60000 },
  });
  const uri = mongo.getUri('krishisarthi_test');
  process.env.MONGODB_URI = uri;
  await mongoose.connect(uri, { dbName: 'krishisarthi_test' });

  const { createApp } = await import('../../app.js');
  const app = createApp({
    env: process.env,
    ...options,
  });

  return {
    app,
    mongo,
    request: request(app),
    async cleanup() {
      await mongoose.disconnect();
      await mongo.stop();
    },
  };
}

export async function resetCollections() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function demoAgent(app, overrides = {}) {
  const { default: request } = await import('supertest');
  const agent = request.agent(app);
  const response = await agent.post('/api/auth/demo').send({
    name: 'Test Farmer',
    phone: '9876543210',
    role: 'Farmer',
    ...overrides,
  });
  if (response.status !== 200) {
    throw new Error(`Demo login failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { agent, user: response.body.user };
}
