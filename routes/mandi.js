import { Router } from 'express';
import { asyncHandler, escapeRegExp } from '../utils/http.js';

const router = Router();
const SAMPLE_RATES = [
  { crop: 'Wheat (Sharbati)', mandi: 'Kanpur Grain Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 2420, previousPrice: 2380 },
  { crop: 'Paddy (Basmati 1121)', mandi: 'Lucknow APMC', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 3850, previousPrice: 3790 },
  { crop: 'Potato (Chipsona)', mandi: 'Agra Wholesale', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 1520, previousPrice: 1460 },
  { crop: 'Mustard (Yellow)', mandi: 'Kanpur Grain Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 5480, previousPrice: 5410 },
  { crop: 'Onion (Red)', mandi: 'Nashik Hub', location: 'Maharashtra', unit: 'Quintal', unitPrice: 2650, previousPrice: 2580 },
  { crop: 'Tomato (Hybrid)', mandi: 'Sitapur Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 2100, previousPrice: 2150 },
  { crop: 'Kabuli Chana', mandi: 'Indore Mandi', location: 'Madhya Pradesh', unit: 'Quintal', unitPrice: 6200, previousPrice: 6080 },
  { crop: 'Green Peas', mandi: 'Varanasi Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 3400, previousPrice: 3320 },
  { crop: 'Soybean', mandi: 'Indore Mandi', location: 'Madhya Pradesh', unit: 'Quintal', unitPrice: 4650, previousPrice: 4580 },
  { crop: 'Yellow Maize (Makka)', mandi: 'Bahraich Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 2180, previousPrice: 2140 },
  { crop: 'Masoor Dal (Red Lentils)', mandi: 'Kanpur Grain Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 6450, previousPrice: 6390 },
  { crop: 'Turmeric Fingers', mandi: 'Varanasi Spice Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 13800, previousPrice: 13500 },
  { crop: 'Desi Garlic (Lahsun)', mandi: 'Kota Mandi', location: 'Rajasthan', unit: 'Quintal', unitPrice: 13200, previousPrice: 12900 },
  { crop: 'Cauliflower', mandi: 'Barabanki Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 1850, previousPrice: 1920 },
];

router.get('/', asyncHandler(async (req, res) => {
  const env = req.app.locals.env;
  if (env.MANDI_API_URL) {
    const url = new URL(env.MANDI_API_URL);
    if (!['https:', 'http:'].includes(url.protocol)) return res.status(503).json({ success: false, error: 'Mandi provider is unavailable', code: 'MANDI_PROVIDER_ERROR' });
    if (req.query.search) url.searchParams.set('search', String(req.query.search).slice(0, 100));
    if (req.query.location) url.searchParams.set('location', String(req.query.location).slice(0, 100));
    try {
      const response = await fetch(url, { headers: env.MANDI_API_KEY ? { 'x-api-key': env.MANDI_API_KEY } : {}, signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`Provider status ${response.status}`);
      const payload = await response.json();
      const rates = Array.isArray(payload) ? payload : payload.rates;
      if (!Array.isArray(rates)) throw new Error('Provider returned no rates array');
      return res.json({ success: true, rates, source: payload.source || 'configured-provider', isLive: true, lastUpdated: payload.lastUpdated || new Date().toISOString(), officialUrl: payload.officialUrl || 'https://agmarknet.gov.in/' });
    } catch {
      return res.status(503).json({ success: false, error: 'Configured mandi provider is unavailable. No live rates were returned.', code: 'MANDI_PROVIDER_ERROR' });
    }
  }

  let rates = SAMPLE_RATES;
  if (req.query.search) {
    const regex = new RegExp(escapeRegExp(String(req.query.search).slice(0, 100)), 'i');
    rates = rates.filter(rate => regex.test(rate.crop) || regex.test(rate.mandi));
  }
  if (req.query.crop) {
    const regex = new RegExp(escapeRegExp(String(req.query.crop).slice(0, 100)), 'i');
    rates = rates.filter(rate => regex.test(rate.crop));
  }
  if (req.query.location) {
    const regex = new RegExp(escapeRegExp(String(req.query.location).slice(0, 100)), 'i');
    rates = rates.filter(rate => regex.test(rate.mandi) || regex.test(rate.location));
  }
  const lastUpdated = `${new Date().toISOString().slice(0, 10)}T06:00:00.000Z`;
  res.json({
    success: true,
    rates: rates.map(rate => ({ ...rate, price: rate.unitPrice, change: rate.unitPrice - rate.previousPrice, trend: rate.unitPrice >= rate.previousPrice ? 'up' : 'down', lastUpdated, isDemo: true })),
    source: 'sample', isLive: false, lastUpdated,
    label: 'Sample data — not live government market information',
    officialUrl: 'https://agmarknet.gov.in/',
  });
}));

export default router;
