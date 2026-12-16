import dotenv from 'dotenv';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Listing from '../models/Listing.js';
import WholesaleLot from '../models/WholesaleLot.js';
import Demand from '../models/Demand.js';
import LogisticsBatch from '../models/LogisticsBatch.js';

export async function seedDemoData() {
  const [farmer] = await Promise.all([
    User.findOneAndUpdate({ phone: '9000000001' }, { $set: { name: 'Demo Farmer', role: 'Farmer', language: 'en', location: 'Sitapur', source: 'demo' } }, { upsert: true, returnDocument: 'after', runValidators: true }),
    User.findOneAndUpdate({ phone: '9000000002' }, { $set: { name: 'Demo Buyer', role: 'Consumer', language: 'en', location: 'Lucknow', source: 'demo' } }, { upsert: true, returnDocument: 'after', runValidators: true }),
    User.findOneAndUpdate({ phone: '9000000003' }, { $set: { name: 'Demo Trader', role: 'Trader', language: 'hi', location: 'Kanpur', source: 'demo' } }, { upsert: true, returnDocument: 'after', runValidators: true }),
  ]);
  const buyer = await User.findOne({ phone: '9000000002' });
  await Listing.findOneAndUpdate(
    { owner: farmer._id, item: 'Demo Tomatoes', source: 'demo-seed' },
    { $set: { description: 'Clearly labelled demonstration produce', quantity: 80, initialQuantity: 80, unit: 'Kg', unitPrice: 32, price: 32, location: 'Sitapur', imageUrl: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?q=80&w=900&auto=format&fit=crop', availability: 'Available', farmerId: farmer._id, farmerName: farmer.name, isDemo: true } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  await WholesaleLot.findOneAndUpdate(
    { owner: farmer._id, crop: 'Demo Wheat', source: 'demo-seed' },
    { $set: { description: 'Demonstration bulk lot', quantity: 120, initialQuantity: 120, unit: 'Quintal', unitPrice: 2300, price: 2300, location: 'Sitapur', hub: 'Kanpur Grain Mandi', harvestDate: new Date('2026-12-01'), imageUrl: 'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?q=80&w=900&auto=format&fit=crop', availability: 'Available', farmerId: farmer._id, isDemo: true } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  await Demand.findOneAndUpdate(
    { buyer: buyer._id, crop: 'Demo Wheat', isDemo: true },
    { $set: { quantity: 40, unit: 'Quintal', targetRate: 2400, location: 'Lucknow', deliveryDate: new Date('2027-01-15'), notes: 'Demonstration buyer requirement', status: 'Open' } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  await LogisticsBatch.findOneAndUpdate(
    { batchId: 'DEMO-LOG-001' },
    { $setOnInsert: { owner: farmer._id, origin: 'Sitapur', destination: 'Kanpur Grain Mandi', route: 'Sitapur → Kanpur Grain Mandi', vehicleType: 'Truck', carrier: 'Demonstration Carrier', contact: '', capacity: 100, pooledQuantity: 0, cost: 85, comparisonCost: 110, schedule: new Date('2027-01-10T06:00:00.000Z'), estimatedArrival: new Date('2027-01-10T12:00:00.000Z'), status: 'Scheduled', statusHistory: [{ status: 'Scheduled', note: 'Demonstration route created' }], isDemo: true, source: 'demo-seed' } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  return { farmerPhone: '9000000001', buyerPhone: '9000000002', traderPhone: '9000000003', label: 'All seeded records are marked demo.' };
}

async function main() {
  dotenv.config();
  if (process.env.NODE_ENV === 'production' || !process.argv.includes('--yes')) {
    console.log('Refusing to seed. Use only in development with: npm run seed -- --yes');
    return;
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined });
  const result = await seedDemoData();
  console.log(JSON.stringify(result, null, 2));
  await mongoose.disconnect();
}

if (process.argv[1]?.endsWith('seed-demo.js')) main().catch(error => { console.error(error.message); process.exit(1); });
