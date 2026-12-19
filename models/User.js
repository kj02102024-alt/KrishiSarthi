import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    // Legacy WhatsApp and web identities remain supported.
    phone: { type: String, unique: true, sparse: true, index: true, trim: true },
    whatsappId: { type: String, index: true, sparse: true },
    firebaseUid: { type: String, unique: true, sparse: true, index: true },
    name: { type: String, default: 'Farmer', trim: true, maxlength: 80 },
    role: { type: String, enum: ['Farmer', 'Consumer', 'Trader'], default: 'Farmer', index: true },
    source: { type: String, default: 'whatsapp' },
    location: { type: String, default: '', trim: true, maxlength: 160 },
    language: { type: String, default: 'en', trim: true, maxlength: 12 },
    avatarUrl: { type: String, default: '', trim: true, maxlength: 500 },
    phoneVerified: { type: Boolean, default: false },
    phoneVerifiedAt: { type: Date, default: null },
    whatsappLinked: { type: Boolean, default: false },
    whatsappLinkedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export default mongoose.models.User || mongoose.model('User', userSchema);
