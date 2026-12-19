import mongoose from 'mongoose';

const whatsappSessionSchema = new mongoose.Schema(
  {
    whatsappId: { type: String, required: true, unique: true, index: true },
    phone: { type: String, index: true },
    step: { type: String, default: 'idle' },
    draft: { type: mongoose.Schema.Types.Mixed, default: {} },
    language: { type: String, default: 'en' },
    expiryAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

export default mongoose.models.WhatsAppSession
  || mongoose.model('WhatsAppSession', whatsappSessionSchema);
