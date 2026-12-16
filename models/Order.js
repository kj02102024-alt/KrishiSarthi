import mongoose from 'mongoose';

const STATUSES = ['Order Placed', 'Confirmed', 'Dispatched', 'In Transit', 'Delivered', 'Cancelled'];

const timelineEntrySchema = new mongoose.Schema({
  status: { type: String, enum: STATUSES, required: true },
  timestamp: { type: Date, default: Date.now },
  note: { type: String, default: '', maxlength: 500 },
}, { _id: false });

const orderSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    listing: { type: mongoose.Schema.Types.ObjectId, refPath: 'listingModel', index: true },
    listingModel: { type: String, enum: ['Listing', 'WholesaleLot'] },
    // Legacy contact/display fields are retained for existing records.
    buyerPhone: { type: String, default: '', index: true },
    buyerName: { type: String, default: 'Buyer' },
    sellerPhone: { type: String, default: '' },
    sellerName: { type: String, default: 'Seller' },
    item: { type: String, required: true, trim: true },
    qty: { type: String, required: true, trim: true },
    quantity: { type: Number, min: 0.000001 },
    unit: { type: String, default: 'Kg' },
    unitPrice: { type: Number, min: 0 },
    totalAmount: { type: Number, min: 0 },
    // Legacy price remains the order total, never a client-provided price.
    price: { type: Number, required: true, min: 0 },
    deliveryAddress: { type: String, default: '', trim: true, maxlength: 500 },
    orderType: { type: String, enum: ['Local', 'Wholesale'], default: 'Local', index: true },
    status: { type: String, enum: STATUSES, default: 'Order Placed', index: true },
    timeline: [timelineEntrySchema],
    paymentLabel: { type: String, default: 'Demo order confirmation — no online payment collected' },
  },
  { timestamps: true },
);

orderSchema.index({ buyer: 1, createdAt: -1 });
orderSchema.index({ seller: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });

export default mongoose.models.Order || mongoose.model('Order', orderSchema);
