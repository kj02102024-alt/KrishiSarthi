import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { seedDemoData } from './seed-demo.js';

process.env.NODE_ENV = 'test';
process.env.DEMO_AUTH_ENABLED = 'true';
process.env.ALLOW_DEMO_AUTH = 'false';
process.env.SESSION_SECRET = 'browser-demo-only-secret-not-for-production';
process.env.GEMINI_API_KEY = '';
process.env.WHATSAPP_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.MANDI_API_URL = '';
const mongo = await MongoMemoryServer.create({ instance: { dbName: 'krishisarthi_browser_demo', launchTimeout: 60000 } });
await mongoose.connect(mongo.getUri('krishisarthi_browser_demo'), { dbName: 'krishisarthi_browser_demo' });
await seedDemoData();
const app = createApp({ env: process.env });
const port = Number(process.env.DEMO_PORT) || 4175;
const server = app.listen(port, () => console.log(`Browser demo listening on http://localhost:${port}`));
async function stop() { await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await mongo.stop(); process.exit(0); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
