import Listing from '../models/Listing.js';
import { createMarketplaceRouter } from '../services/marketplaceService.js';

export default createMarketplaceRouter({
  model: Listing,
  kind: 'Local',
  createRoles: ['Farmer'],
});
