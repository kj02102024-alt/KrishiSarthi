import mongoose from "mongoose";

const joinedFarmerSchema = new mongoose.Schema(
  {
    farmerId: { type: String, required: true },
    name: { type: String, default: "Farmer" },
    phone: { type: String, default: "" },
    crop: { type: String, default: "" },
    quantity: { type: Number, default: 0 }, // in Quintals
    distanceKm: { type: Number, default: 0 },
    rating: { type: Number, default: 4.8 },
  },
  { _id: false }
);

const farmerPoolSchema = new mongoose.Schema(
  {
    poolId: {
      type: String,
      unique: true,
      index: true,
    },
    hostFarmerId: {
      type: String,
      required: true,
      index: true,
    },
    hostFarmerName: {
      type: String,
      default: "Host Farmer",
    },
    hostFarmerPhone: {
      type: String,
      default: "",
    },
    joinedFarmerIds: [
      {
        type: String,
      },
    ],
    joinedFarmers: [joinedFarmerSchema],
    cropType: {
      type: String,
      required: true,
      trim: true,
    },
    totalQuantity: {
      type: Number,
      required: true,
      min: 1, // in Quintals
    },
    targetMarket: {
      type: String,
      required: true,
      trim: true,
    },
    estimatedSavings: {
      type: String,
      default: "25%",
    },
    status: {
      type: String,
      enum: ["Open", "Formed", "In Transit", "Completed", "Cancelled"],
      default: "Open",
      index: true,
    },
    notes: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

export default mongoose.model("FarmerPool", farmerPoolSchema);
