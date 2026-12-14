import { Router } from "express";
import FarmerPool from "../models/FarmerPool.js";
import Listing from "../models/Listing.js";
import {
  sendPoolCreatedAlert,
  sendPoolInviteAlert,
} from "../services/whatsappService.js";

const router = Router();

function generatePoolId() {
  const timeHex = Date.now().toString(36).toUpperCase();
  const randNum = Math.floor(1000 + Math.random() * 9000);
  return `POOL-${timeHex}-${randNum}`;
}

// In-memory fallback dataset for nearby farmers with active inventory
const defaultNearbyFarmers = [
  {
    farmerId: "FARM-101",
    name: "Ram Charan Verma",
    phone: "9876543210",
    location: "Sitapur Rural Hub",
    distanceKm: 3.2,
    crop: "Sharbati Wheat",
    cropType: "Wheat",
    quantity: 25, // Quintals
    rating: 4.9,
    tradesCompleted: 38,
    active: true,
  },
  {
    farmerId: "FARM-102",
    name: "Gurpreet Singh Dhillon",
    phone: "9812345678",
    location: "Sidhauli Outskirts",
    distanceKm: 4.8,
    crop: "Kalyan Sona Wheat",
    cropType: "Wheat",
    quantity: 35,
    rating: 4.8,
    tradesCompleted: 42,
    active: true,
  },
  {
    farmerId: "FARM-103",
    name: "Harishankar Yadav",
    phone: "9765432109",
    location: "Bakshi Ka Talab",
    distanceKm: 6.5,
    crop: "Kufri Jyoti Potato",
    cropType: "Potato",
    quantity: 40,
    rating: 4.7,
    tradesCompleted: 29,
    active: true,
  },
  {
    farmerId: "FARM-104",
    name: "Mahesh Prasad Tiwari",
    phone: "9934567890",
    location: "Mahona Village",
    distanceKm: 7.1,
    crop: "Desi Red Tomato",
    cropType: "Tomato",
    quantity: 18,
    rating: 4.9,
    tradesCompleted: 51,
    active: true,
  },
  {
    farmerId: "FARM-105",
    name: "Balwinder Kaur",
    phone: "9823456781",
    location: "Itaunja Mandi Border",
    distanceKm: 8.4,
    crop: "Yellow Mustard (Sarson)",
    cropType: "Mustard",
    quantity: 20,
    rating: 4.8,
    tradesCompleted: 23,
    active: true,
  },
  {
    farmerId: "FARM-106",
    name: "Suresh Chandra Maurya",
    phone: "9911223344",
    location: "Chinhat Rural Belt",
    distanceKm: 9.6,
    crop: "Nashik Red Onion",
    cropType: "Onion",
    quantity: 30,
    rating: 4.6,
    tradesCompleted: 19,
    active: true,
  },
  {
    farmerId: "FARM-107",
    name: "Devendra Singh Chauhan",
    phone: "9870011223",
    location: "Mohanlalganj Farms",
    distanceKm: 11.2,
    crop: "Organic Soybean",
    cropType: "Soybean",
    quantity: 50,
    rating: 4.9,
    tradesCompleted: 64,
    active: true,
  },
];

// In-memory fallback pool store if MongoDB is not connected
let inMemoryPools = [];

/**
 * GET /api/pooling/nearby or /pooling/nearby
 * Fetches nearby farmers with active crop inventory for pooling
 */
router.get(["/nearby", "/pooling/nearby"], async (req, res) => {
  try {
    const { crop, maxDistance, currentPhone } = req.query;

    let farmers = [...defaultNearbyFarmers];

    // Attempt to pull real listings from MongoDB if connected
    try {
      const dbListings = await Listing.find({}).limit(20).lean();
      if (dbListings && dbListings.length > 0) {
        dbListings.forEach((l, idx) => {
          const qtyNum = parseFloat(String(l.qty || "").replace(/[^\d.]/g, "")) || 15;
          farmers.push({
            farmerId: String(l.farmerId || `FARM-DB-${idx + 1}`),
            name: l.farmerName || "Verified Producer",
            phone: l.phone || "",
            location: l.location || "Nearby Farm Cluster",
            distanceKm: parseFloat((2.5 + (idx % 8) * 1.4).toFixed(1)),
            crop: l.item,
            cropType: l.item.split(" ")[0] || l.item,
            quantity: qtyNum,
            rating: 4.8,
            tradesCompleted: 15 + idx * 3,
            active: true,
          });
        });
      }
    } catch (e) {
      // Use default nearby farmers list
    }

    // Filter by crop if requested
    if (crop && crop !== "all" && crop !== "All") {
      const search = crop.toLowerCase();
      farmers = farmers.filter(
        (f) =>
          f.crop.toLowerCase().includes(search) ||
          f.cropType.toLowerCase().includes(search)
      );
    }

    // Filter by max distance if requested
    if (maxDistance) {
      const maxKm = parseFloat(maxDistance);
      if (!isNaN(maxKm)) {
        farmers = farmers.filter((f) => f.distanceKm <= maxKm);
      }
    }

    // Exclude current user's phone if provided
    if (currentPhone) {
      const cleanPhone = String(currentPhone).replace(/\D/g, "").slice(-10);
      farmers = farmers.filter((f) => {
        const fPhone = String(f.phone || "").replace(/\D/g, "").slice(-10);
        return !cleanPhone || fPhone !== cleanPhone;
      });
    }

    res.json({
      success: true,
      count: farmers.length,
      farmers,
    });
  } catch (error) {
    console.error("Error fetching nearby farmers:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch nearby farmers",
      farmers: defaultNearbyFarmers,
    });
  }
});

/**
 * POST /api/pooling/create or /pooling/create
 * Initiates a pool invite / group wholesale order
 */
router.post(["/create", "/pooling/create"], async (req, res) => {
  try {
    const {
      hostFarmerId,
      hostFarmerName,
      hostFarmerPhone,
      joinedFarmerIds,
      joinedFarmers,
      targetCrop,
      combinedQuantity,
      targetMarket,
      estimatedSavings,
      notes,
    } = req.body;

    if (!hostFarmerId && !hostFarmerPhone) {
      return res.status(400).json({ error: "Host farmer identifier is required" });
    }

    if (!targetCrop || !targetMarket) {
      return res.status(400).json({ error: "Target crop and target market are required" });
    }

    const poolId = generatePoolId();
    const qty = parseFloat(combinedQuantity) || 10;
    const ids = Array.isArray(joinedFarmerIds) ? joinedFarmerIds : [];
    const farmersList = Array.isArray(joinedFarmers) ? joinedFarmers : [];

    const newPoolData = {
      poolId,
      hostFarmerId: String(hostFarmerId || hostFarmerPhone || "FARM-HOST"),
      hostFarmerName: hostFarmerName || "Current Farmer",
      hostFarmerPhone: hostFarmerPhone || "",
      joinedFarmerIds: ids,
      joinedFarmers: farmersList,
      cropType: targetCrop,
      totalQuantity: qty,
      targetMarket,
      estimatedSavings: estimatedSavings || "~25-30%",
      status: "Formed",
      notes: notes || `Wholesale group pool assembled for ${targetMarket}`,
      createdAt: new Date(),
    };

    // Automated WhatsApp Notifications for Host & Invited Nearby Farmers (asynchronous)
    try {
      sendPoolCreatedAlert(newPoolData).catch((err) => {
        console.warn("[Pooling] WhatsApp host pool alert notice:", err.message);
      });

      if (farmersList && farmersList.length > 0) {
        for (const farmer of farmersList) {
          if (farmer && farmer.phone) {
            sendPoolInviteAlert(newPoolData, farmer.phone, farmer.name).catch((err) => {
              console.warn(`[Pooling] WhatsApp invite alert notice for ${farmer.phone}:`, err.message);
            });
          }
        }
      }
    } catch (waErr) {
      console.warn("[Pooling] WhatsApp notification dispatch warning:", waErr.message);
    }

    // Try persisting to MongoDB
    try {
      const created = await FarmerPool.create(newPoolData);
      inMemoryPools.unshift(created.toObject());
      return res.status(201).json({
        success: true,
        message: "Wholesale farmer pool created successfully!",
        pool: created,
      });
    } catch (dbErr) {
      console.warn("MongoDB unavailable for FarmerPool, using in-memory:", dbErr.message);
      inMemoryPools.unshift(newPoolData);
      return res.status(201).json({
        success: true,
        message: "Wholesale farmer pool created successfully (in-memory)!",
        pool: newPoolData,
      });
    }
  } catch (error) {
    console.error("Error creating farmer pool:", error);
    res.status(500).json({
      success: false,
      error: "Failed to create farmer pool",
    });
  }
});

/**
 * POST /api/pooling/invite or /pooling/invite
 * Direct trigger to invite a nearby farmer to a pool via WhatsApp
 */
router.post(["/invite", "/pooling/invite"], async (req, res) => {
  try {
    const { poolId, farmerPhone, farmerName } = req.body || {};
    if (!farmerPhone) {
      return res.status(400).json({ error: "Farmer phone number is required" });
    }

    let pool = inMemoryPools.find((p) => p.poolId === poolId);
    if (!pool) {
      try {
        pool = await FarmerPool.findOne({ poolId }).lean();
      } catch (e) {}
    }

    const fallbackPool = pool || {
      poolId: poolId || "POOL-DIRECT",
      cropType: "Wholesale Harvest",
      targetMarket: "Regional Wholesale Mandi",
      estimatedSavings: "25-30%",
      hostFarmerName: "Cooperating Farmer",
    };

    const sent = await sendPoolInviteAlert(fallbackPool, farmerPhone, farmerName || "Farmer");
    res.json({
      success: true,
      message: `WhatsApp invite dispatched to ${farmerPhone}`,
      delivered: sent,
    });
  } catch (err) {
    console.error("Pooling invite error:", err);
    res.status(500).json({ error: "Failed to dispatch invite: " + err.message });
  }
});

/**
 * GET /api/pooling/pools or /pooling/pools
 * Fetches all formed farmer pools
 */
router.get(["/pools", "/pooling/pools"], async (req, res) => {
  try {
    let pools = [];
    try {
      pools = await FarmerPool.find({}).sort({ createdAt: -1 }).limit(20).lean();
    } catch (e) {
      pools = inMemoryPools;
    }

    // Merge in-memory if DB was empty
    if (!pools || pools.length === 0) {
      pools = inMemoryPools;
    }

    res.json({
      success: true,
      count: pools.length,
      pools,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: "Failed to fetch farmer pools",
    });
  }
});

export default router;
