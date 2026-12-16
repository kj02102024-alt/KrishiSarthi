import mongoose from 'mongoose';

const wholesaleLotSchema = new mongoose.Schema(
  {
    crop: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    quantity: { type: Number, required: true, min: 0 },
    initialQuantity: { type: Number, min: 0 },
    unit: { type: String, enum: ['Quintal'], default: 'Quintal' },
    unitPrice: { type: Number, required: true, min: 0 },
    price: { type: Number, required: true, min: 0 },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    hub: { type: String, required: true, trim: true, maxlength: 160 },
    harvestDate: { type: Date },
    availability: { type: String, enum: ['Available', 'Sold Out', 'Inactive'], default: 'Available', index: true },
    imageUrl: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
      validate: {
        validator(value) {
          if (!value) return true;
          try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
        },
        message: 'imageUrl must be an HTTP(S) URL',
      },
    },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farmerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    source: { type: String, default: 'web' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

wholesaleLotSchema.index({ crop: 1, hub: 1, availability: 1 });
wholesaleLotSchema.index({ owner: 1, createdAt: -1 });
wholesaleLotSchema.index({ unitPrice: 1, quantity: 1 });

export default mongoose.models.WholesaleLot || mongoose.model('WholesaleLot', wholesaleLotSchema);
