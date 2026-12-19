import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { createApp } from './app.js';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();
let server;

async function start() {
  if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
    throw new Error('SESSION_SECRET with at least 32 characters is required in production.');
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    if (process.env.NODE_ENV === 'production') throw new Error('MONGODB_URI is required in production.');
    console.warn('MONGODB_URI is not set. The server will start in a degraded state; database operations will fail honestly.');
  } else {
    try {
      await mongoose.connect(uri, { dbName: process.env.MONGODB_DB_NAME || undefined, serverSelectionTimeoutMS: 10000 });
      console.log('Connected to MongoDB');
    } catch (error) {
      if (process.env.NODE_ENV === 'production') throw error;
      console.error(`MongoDB connection failed: ${error.message}. Starting in degraded mode.`);
    }
  }

  server = app.listen(PORT, () => {
    console.log(`KrishiSarthi listening on http://localhost:${PORT}`);
    console.log(`WhatsApp webhook: http://localhost:${PORT}/webhook`);
  });
}

async function shutdown(signal) {
  console.log(`${signal} received; closing KrishiSarthi cleanly.`);
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch(error => {
  console.error(`KrishiSarthi startup failed: ${error.message}`);
  process.exit(1);
});

export default createApp;