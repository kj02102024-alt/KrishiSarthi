import mongoose from 'mongoose';

const historySchema = new mongoose.Schema({
  status: { type: String, enum: ['Joined', 'Cancelled'], required: true },
  timestamp: { type: Date, default: Date.now },
  note: { type: String, default: '', maxlength: 500 },
}, { _id: false });

const logisticsParticipantSchema = new mongoose.Schema(
  {
    bookingId: { type: String, required: true, unique: true, index: true },
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'LogisticsBatch', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userName: { type: String, default: 'Farmer', maxlength: 80 },
    crop: { type: String, required: true, trim: true, maxlength: 120 },
    quantity: { type: Number, required: true, min: 0.000001 },
    unit: { type: String, enum: ['Quintal'], default: 'Quintal' },
    status: { type: String, enum: ['Joined', 'Cancelled'], default: 'Joined', index: true },
    statusHistory: [historySchema],
  },
  { timestamps: true },
);

logisticsParticipantSchema.index({ batch: 1, user: 1 }, { unique: true });
logisticsParticipantSchema.index({ user: 1, createdAt: -1 });
logisticsParticipantSchema.index({ batch: 1, status: 1 });

export default mongoose.models.LogisticsParticipant || mongoose.model('LogisticsParticipant', logisticsParticipantSchema);
