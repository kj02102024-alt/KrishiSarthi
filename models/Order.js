import mongoose from "mongoose";

const timelineEntrySchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ["Order Placed", "Dispatched", "In Transit", "Delivered", "Cancelled"],
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
  note: {
    type: String,
    default: "",
  },
});

const orderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    buyerPhone: {
      type: String,
      required: true,
      index: true,
    },
    buyerName: {
      type: String,
      default: "Buyer",
    },
    sellerPhone: {
      type: String,
      default: "",
    },
    sellerName: {
      type: String,
      default: "Seller",
    },
    item: {
      type: String,
      required: true,
      trim: true,
    },
    qty: {
      type: String,
      required: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    deliveryAddress: {
      type: String,
      default: "",
      trim: true,
    },
    orderType: {
      type: String,
      enum: ["Local", "Wholesale"],
      default: "Local",
    },
    status: {
      type: String,
      enum: ["Order Placed", "Dispatched", "In Transit", "Delivered", "Cancelled"],
      default: "Order Placed",
      index: true,
    },
    timeline: [timelineEntrySchema],
  },
  { timestamps: true }
);

export default mongoose.model("Order", orderSchema);
