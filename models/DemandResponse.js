import mongoose from 'mongoose';

const demandResponseSchema = new mongoose.Schema(
  {
    demand: { type: mongoose.Schema.Types.ObjectId, ref: 'Demand', required: true, index: true },
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farmerName: { type: String, default: 'Farmer', maxlength: 80 },
    quantity: { type: Number, required: true, min: 0.000001 },
    proposedRate: { type: Number, required: true, min: 0.000001 },
    notes: { type: String, default: '', trim: true, maxlength: 2000 },
    status: { type: String, enum: ['Pending', 'Accepted', 'Rejected', 'Withdrawn'], default: 'Pending', index: true },
  },
  { timestamps: true },
);

demandResponseSchema.index({ demand: 1, farmer: 1 }, { unique: true });
demandResponseSchema.index({ farmer: 1, createdAt: -1 });

export default mongoose.models.DemandResponse || mongoose.model('DemandResponse', demandResponseSchema);
