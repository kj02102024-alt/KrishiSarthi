import mongoose from 'mongoose';

const demandSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    crop: { type: String, required: true, trim: true, maxlength: 120, index: true },
    quantity: { type: Number, required: true, min: 0.000001 },
    unit: { type: String, default: 'Quintal', trim: true, maxlength: 24 },
    targetRate: { type: Number, min: 0, default: null },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    deliveryDate: { type: Date },
    notes: { type: String, default: '', trim: true, maxlength: 2000 },
    status: { type: String, enum: ['Open', 'Fulfilled', 'Closed', 'Cancelled'], default: 'Open', index: true },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

demandSchema.index({ buyer: 1, createdAt: -1 });
demandSchema.index({ crop: 1, status: 1, location: 1 });

export default mongoose.models.Demand || mongoose.model('Demand', demandSchema);
