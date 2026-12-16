import WholesaleLot from '../models/WholesaleLot.js';
import { createMarketplaceRouter } from '../services/marketplaceService.js';

export default createMarketplaceRouter({
  model: WholesaleLot,
  kind: 'Wholesale',
  createRoles: ['Farmer', 'Trader'],
});
