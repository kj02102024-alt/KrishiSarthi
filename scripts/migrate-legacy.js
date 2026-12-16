import dotenv from 'dotenv';
import mongoose from 'mongoose';

function numericQuantity(value) {
  const match = String(value || '').trim().match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

export async function migrateLegacy({ apply = false } = {}) {
  const db = mongoose.connection.db;
  const report = { mode: apply ? 'apply' : 'dry-run', listingsExamined: 0, listingsUpdated: 0, ordersExamined: 0, ordersUpdated: 0, pricingSkipped: 0, warnings: [] };
  const listings = await db.collection('listings').find({ $or: [{ quantity: { $exists: false } }, { unitPrice: { $exists: false } }, { owner: { $exists: false } }, { initialQuantity: { $exists: false } }] }).toArray();
  for (const listing of listings) {
    report.listingsExamined += 1;
    const updates = {};
    if (!Number.isFinite(listing.quantity)) {
      const quantity = numericQuantity(listing.qty);
      if (quantity !== null && quantity >= 0) updates.quantity = quantity;
    }
    const effectiveQuantity = updates.quantity ?? listing.quantity;
    if (!Number.isFinite(listing.initialQuantity) && Number.isFinite(effectiveQuantity)) updates.initialQuantity = effectiveQuantity;
    if (!Number.isFinite(listing.unitPrice) && Number.isFinite(listing.price)) {
      if (listing.source === 'whatsapp') report.pricingSkipped += 1;
      else updates.unitPrice = listing.price;
    }
    if (!listing.owner && listing.farmerId && mongoose.isValidObjectId(listing.farmerId)) updates.owner = listing.farmerId;
    if (!listing.owner && !listing.farmerId && listing.phone) {
      const user = await db.collection('users').findOne({ phone: listing.phone });
      if (user) { updates.owner = user._id; updates.farmerId = user._id; }
    }
    if (Object.keys(updates).length) {
      report.listingsUpdated += 1;
      if (apply) await db.collection('listings').updateOne({ _id: listing._id }, { $set: updates });
    }
  }
  const orders = await db.collection('orders').find({ $or: [{ quantity: { $exists: false } }, { totalAmount: { $exists: false } }, { unitPrice: { $exists: false } }] }).toArray();
  for (const order of orders) {
    report.ordersExamined += 1;
    const updates = {};
    if (!Number.isFinite(order.quantity)) {
      const quantity = numericQuantity(order.qty);
      if (quantity !== null && quantity > 0) updates.quantity = quantity;
    }
    const quantity = updates.quantity ?? order.quantity;
    if (!Number.isFinite(order.totalAmount) && Number.isFinite(order.price)) updates.totalAmount = order.price;
    const total = updates.totalAmount ?? order.totalAmount ?? order.price;
    if (!Number.isFinite(order.unitPrice) && quantity > 0 && Number.isFinite(total)) updates.unitPrice = total / quantity;
    if (Object.keys(updates).length) {
      report.ordersUpdated += 1;
      if (apply) await db.collection('orders').updateOne({ _id: order._id }, { $set: updates });
    }
  }
  if (report.pricingSkipped) report.warnings.push(`${report.pricingSkipped} WhatsApp listings kept their recorded price but were not assigned a unit price. Owners must confirm price semantics before orders are enabled.`);
  return report;
}

async function main() {
  dotenv.config();
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME || undefined });
  const report = await migrateLegacy({ apply });
  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

if (process.argv[1]?.endsWith('migrate-legacy.js')) main().catch(error => { console.error(error.message); process.exit(1); });
