import mongoose from 'mongoose';

const STATUSES = ['Scheduled', 'Loading Cargo', 'In Transit', 'Delivered', 'Cancelled'];
const historySchema = new mongoose.Schema({
  status: { type: String, enum: STATUSES, required: true },
  timestamp: { type: Date, default: Date.now },
  note: { type: String, default: '', maxlength: 500 },
}, { _id: false });

const logisticsBatchSchema = new mongoose.Schema(
  {
    batchId: { type: String, required: true, unique: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    isDemo: { type: Boolean, default: false, index: true },
    source: { type: String, default: 'web' },
    origin: { type: String, required: true, trim: true, maxlength: 160 },
    destination: { type: String, required: true, trim: true, maxlength: 160 },
    route: { type: String, required: true, trim: true, maxlength: 330 },
    vehicleType: { type: String, default: 'Shared Farm Carrier', trim: true, maxlength: 120 },
    carrier: { type: String, required: true, trim: true, maxlength: 160 },
    contact: { type: String, default: '', trim: true, maxlength: 80 },
    capacity: { type: Number, required: true, min: 0.000001 },
    pooledQuantity: { type: Number, default: 0, min: 0 },
    cost: { type: Number, default: 0, min: 0 },
    comparisonCost: { type: Number, default: null, min: 0 },
    schedule: { type: Date, required: true, index: true },
    estimatedArrival: { type: Date },
    status: { type: String, enum: STATUSES, default: 'Scheduled', index: true },
    statusHistory: [historySchema],
  },
  { timestamps: true },
);

logisticsBatchSchema.index({ origin: 1, destination: 1, status: 1, schedule: 1 });
logisticsBatchSchema.index({ owner: 1, createdAt: -1 });

export default mongoose.models.LogisticsBatch || mongoose.model('LogisticsBatch', logisticsBatchSchema);
