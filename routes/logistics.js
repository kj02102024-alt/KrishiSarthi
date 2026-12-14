import { Router } from "express";
import LogisticsBooking from "../models/LogisticsBooking.js";

const router = Router();

function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

function generateBookingId() {
  const timeHex = Date.now().toString(36).toUpperCase();
  const randNum = Math.floor(1000 + Math.random() * 9000);
  return `LOG-${timeHex}-${randNum}`;
}

// In-memory / default routes cache for fast response and fallback
let inMemoryBatches = [
  {
    id: "LOG-902",
    route: "Sitapur → Kanpur Grain Mandi",
    carrier: "Eicher 14ft Truck (UP-32-T-8890)",
    driver: "Vikram Sharma (9871122334)",
    filled: 120,
    capacity: 150,
    farmers: ["Ramesh S. (40 Qtl)", "Suresh P. (50 Qtl)", "Mahesh K. (30 Qtl)"],
    savings: "₹110/Qtl",
    status: "In Transit",
    eta: "1 Hr 15 Mins",
    stops: ["Sitapur Hub", "Unnao Bypass", "Kanpur APMC"],
  },
  {
    id: "LOG-401",
    route: "Lucknow Rural → City Express Hub",
    carrier: "Mahindra Bolero Pickup (UP-32-E-1022)",
    driver: "Satish Kumar (9123344556)",
    filled: 75,
    capacity: 100,
    farmers: ["Sita Ram (30 Qtl)", "Shivam Y. (45 Qtl)"],
    savings: "₹85/Qtl",
    status: "Loading Cargo",
    eta: "Departs 6:30 AM",
    stops: ["Banthra Village", "Lucknow Transport Nagar"],
  },
  {
    id: "LOG-108",
    route: "Agra Cold Storage → Delhi Wholesale",
    carrier: "Tata 1613 Heavy Truck (UP-80-AH-4401)",
    driver: "Jaswant Singh (9988112233)",
    filled: 180,
    capacity: 200,
    farmers: ["Manoj Verma (100 Qtl)", "Dharmendra (80 Qtl)"],
    savings: "₹140/Qtl",
    status: "In Transit",
    eta: "2 Hrs 45 Mins",
    stops: ["Agra Hub", "Mathura Toll", "Azadpur Mandi"],
  },
  {
    id: "LOG-550",
    route: "Barabanki → Lucknow Terminal Market",
    carrier: "Swaraj Tractor Trolley (UP-41-B-9002)",
    driver: "Gurpreet Singh (9876001122)",
    filled: 40,
    capacity: 60,
    farmers: ["Gurpreet (25 Qtl)", "Anil Kumar (15 Qtl)"],
    savings: "₹70/Qtl",
    status: "Scheduled",
    eta: "Departs 8:00 AM",
    stops: ["Barabanki Square", "Dubagga Mandi"],
  },
];

/**
 * POST /api/logistics/book
 * Book logistics choosing between "Shared" (freight pooling) and "Individual" (dedicated vehicle)
 */
router.post("/logistics/book", async (req, res) => {
  try {
    const {
      userPhone,
      userName,
      bookingType,
      route,
      vehicleType,
      carrier,
      quantity,
      cropType,
      pickupLocation,
      dropLocation,
      pickupDate,
      estimatedCost,
      savings,
      batchId,
    } = req.body;

    const cleanPhone = normalizePhone(userPhone);
    if (!cleanPhone) {
      return res.status(400).json({ error: "User phone number is required" });
    }

    if (!bookingType || !["Shared", "Individual"].includes(bookingType)) {
      return res.status(400).json({
        error: "Invalid bookingType. Must be 'Shared' (Freight Pooling) or 'Individual' (Private Vehicle).",
      });
    }

    if (!route && (!pickupLocation || !dropLocation)) {
      return res.status(400).json({ error: "Route or pickup and drop locations are required" });
    }

    const calculatedRoute = route || `${pickupLocation} → ${dropLocation}`;
    const bookingId = generateBookingId();

    const booking = await LogisticsBooking.create({
      bookingId,
      userPhone: cleanPhone,
      userName: userName || "Farmer",
      bookingType, // "Shared" or "Individual"
      route: calculatedRoute,
      vehicleType: vehicleType || (bookingType === "Individual" ? "Private Dedicated Truck" : "Shared Pooled Carrier"),
      carrier: carrier || "",
      quantity: quantity || (bookingType === "Shared" ? "10 Qtl" : "Full Vehicle Load"),
      cropType: cropType || "Farm Produce",
      pickupLocation: pickupLocation || "",
      dropLocation: dropLocation || "",
      pickupDate: pickupDate || new Date().toISOString().split("T")[0],
      estimatedCost: Number(estimatedCost) || 0,
      savings: bookingType === "Shared" ? (savings || "Saved ~25% with pooling") : "Direct dedicated service",
      status: "Scheduled",
      batchId: batchId || "",
    });

    // If booking was pooled into an existing batch, update the in-memory batch payload
    if (bookingType === "Shared" && batchId) {
      const batch = inMemoryBatches.find((b) => b.id === batchId);
      if (batch && batch.filled < batch.capacity) {
        batch.filled = Math.min(batch.capacity, batch.filled + 10);
        const tag = `${userName || "Farmer"} (10 Qtl)`;
        if (!batch.farmers.includes(tag)) batch.farmers.push(tag);
      }
    }

    res.status(201).json({ success: true, booking });
  } catch (err) {
    console.error("Logistics booking error:", err);
    res.status(500).json({ error: "Failed to create logistics booking: " + err.message });
  }
});

/**
 * GET /api/logistics/bookings
 * Fetch bookings, optionally filtered by ?phone=
 */
router.get("/logistics/bookings", async (req, res) => {
  try {
    const filter = {};
    if (req.query.phone) {
      filter.userPhone = normalizePhone(req.query.phone);
    }
    const bookings = await LogisticsBooking.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, bookings });
  } catch (err) {
    console.error("Fetch bookings error:", err);
    res.status(500).json({ error: "Failed to load bookings", bookings: [] });
  }
});

/**
 * GET /api/logistics/batches
 * Fetch active logistics batches open for freight pooling
 */
router.get("/logistics/batches", (req, res) => {
  res.json({ success: true, batches: inMemoryBatches });
});

/**
 * POST /api/logistics/batches
 * Deploy a new shared logistics freight batch
 */
router.post("/logistics/batches", (req, res) => {
  try {
    const { route, carrier, capacity, driver, savings, eta } = req.body;
    if (!route || !carrier) {
      return res.status(400).json({ error: "Route and carrier details are required" });
    }

    const newBatch = {
      id: `LOG-${Math.floor(100 + Math.random() * 900)}`,
      route: String(route).trim(),
      carrier: String(carrier).trim(),
      driver: driver || "Verified Regional Transporter",
      filled: 0,
      capacity: Number(capacity) || 100,
      farmers: [],
      savings: savings || "₹95/Qtl",
      status: "Scheduled",
      eta: eta || "Departs Today",
      stops: [route.split("→")[0]?.trim() || "Hub", route.split("→")[1]?.trim() || "Mandi"],
    };

    inMemoryBatches.unshift(newBatch);
    res.status(201).json({ success: true, batch: newBatch });
  } catch (err) {
    console.error("Create batch error:", err);
    res.status(500).json({ error: "Failed to create freight batch" });
  }
});

export default router;
