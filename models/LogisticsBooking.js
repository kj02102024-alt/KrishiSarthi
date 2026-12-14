import mongoose from "mongoose";

const logisticsBookingSchema = new mongoose.Schema(
  {
    bookingId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    userPhone: {
      type: String,
      required: true,
      index: true,
    },
    userName: {
      type: String,
      default: "Farmer",
    },
    bookingType: {
      type: String,
      enum: ["Shared", "Individual"],
      required: true,
      index: true,
    },
    route: {
      type: String,
      required: true,
      trim: true,
    },
    vehicleType: {
      type: String,
      default: "Standard Farm Carrier",
      trim: true,
    },
    carrier: {
      type: String,
      default: "",
    },
    quantity: {
      type: String,
      default: "10 Qtl",
    },
    cropType: {
      type: String,
      default: "Agricultural Produce",
    },
    pickupLocation: {
      type: String,
      default: "",
      trim: true,
    },
    dropLocation: {
      type: String,
      default: "",
      trim: true,
    },
    pickupDate: {
      type: String,
      default: "",
    },
    estimatedCost: {
      type: Number,
      default: 0,
    },
    savings: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["Scheduled", "Loading Cargo", "In Transit", "Delivered", "Cancelled"],
      default: "Scheduled",
    },
    batchId: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

export default mongoose.model("LogisticsBooking", logisticsBookingSchema);
