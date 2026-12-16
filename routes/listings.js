import Listing from '../models/Listing.js';
import { createMarketplaceRouter } from '../services/marketplaceService.js';

// Backward-compatible legacy path backed by the same handlers and MongoDB model.
export default createMarketplaceRouter({
  model: Listing,
  kind: 'Local',
  createRoles: ['Farmer'],
  legacy: true,
});
