import mongoose from 'mongoose';

const whatsappMessageLogSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, unique: true, index: true },
    recipient: { type: String, index: true },
    status: {
      type: String,
      enum: ['accepted', 'sent', 'delivered', 'read', 'failed'],
      default: 'accepted',
    },
    errorCode: { type: String, default: null },
    errorTitle: { type: String, default: null },
    providerTimestamp: { type: Date, default: null },
  },
  { timestamps: true },
);

export default mongoose.models.WhatsAppMessageLog
  || mongoose.model('WhatsAppMessageLog', whatsappMessageLogSchema);
