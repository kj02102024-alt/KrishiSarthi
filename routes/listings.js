import { Router } from "express";
import Listing from "../models/Listing.js";

const router = Router();

// Public listings for the website Local Market
router.get("/listings", async (req, res) => {
  try {
    const listings = await Listing.find()
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
    res.json({ listings });
  } catch (err) {
    console.error("Listings fetch error:", err);
    res.status(500).json({ error: "Failed to load listings", listings: [] });
  }
});

/**
 * PUT/PATCH /api/listings/:id
 * Edit existing listing produce name, quantity, price, and location
 */
const updateListingHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const { item, qty, price, location } = req.body;

    const updates = {};
    if (item !== undefined) updates.item = String(item).trim();
    if (qty !== undefined) updates.qty = String(qty).trim();
    if (price !== undefined) updates.price = Number(price);
    if (location !== undefined) updates.location = String(location).trim();

    const listing = await Listing.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }

    res.json({ success: true, listing });
  } catch (err) {
    console.error("Listing update error:", err);
    res.status(500).json({ error: "Failed to update listing: " + err.message });
  }
};

router.put("/listings/:id", updateListingHandler);
router.patch("/listings/:id", updateListingHandler);

/**
 * DELETE /api/listings/:id
 * Delete a listing
 */
router.delete("/listings/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await Listing.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ error: "Listing not found" });
    }
    res.json({ success: true, message: "Listing deleted" });
  } catch (err) {
    console.error("Listing delete error:", err);
    res.status(500).json({ error: "Failed to delete listing" });
  }
});

export default router;
