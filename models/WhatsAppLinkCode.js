import mongoose from 'mongoose';

const whatsappLinkCodeSchema = new mongoose.Schema(
  {
    codeHash: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    expiryAt: { type: Date, required: true, index: { expires: 0 } },
    used: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export default mongoose.models.WhatsAppLinkCode
  || mongoose.model('WhatsAppLinkCode', whatsappLinkCodeSchema);
