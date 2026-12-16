import mongoose from 'mongoose';

const httpUrl = {
  validator(value) {
    if (!value) return true;
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  },
  message: 'imageUrl must be an HTTP(S) URL',
};

const listingSchema = new mongoose.Schema(
  {
    item: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    // Legacy string quantity/price aliases are preserved for WhatsApp records.
    qty: { type: String, default: '', trim: true },
    quantity: { type: Number, min: 0 },
    initialQuantity: { type: Number, min: 0 },
    unit: { type: String, default: 'Kg', trim: true, maxlength: 24 },
    unitPrice: { type: Number, min: 0 },
    price: { type: Number, required: true, min: 0 },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    imageUrl: { type: String, default: '', trim: true, maxlength: 500, validate: httpUrl },
    availability: { type: String, enum: ['Available', 'Sold Out', 'Inactive'], default: 'Available', index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    farmerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    phone: { type: String, index: true, sparse: true },
    farmerName: { type: String, default: 'Farmer' },
    source: { type: String, default: 'whatsapp' },
    isDemo: { type: Boolean, default: false, index: true },
    rawMessage: { type: String, default: '', select: false },
  },
  { timestamps: true },
);

listingSchema.index({ item: 1, location: 1, availability: 1 });
listingSchema.index({ owner: 1, createdAt: -1 });
listingSchema.index({ unitPrice: 1, quantity: 1 });

export default mongoose.models.Listing || mongoose.model('Listing', listingSchema);
