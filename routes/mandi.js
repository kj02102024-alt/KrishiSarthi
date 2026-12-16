import { Router } from 'express';
import { asyncHandler, escapeRegExp } from '../utils/http.js';

const router = Router();
const SAMPLE_RATES = [
  { crop: 'Wheat', mandi: 'Lucknow APMC', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 2320, previousPrice: 2280 },
  { crop: 'Paddy', mandi: 'Bareilly APMC', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 2200, previousPrice: 2215 },
  { crop: 'Potato', mandi: 'Agra Wholesale', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 1480, previousPrice: 1420 },
  { crop: 'Mustard', mandi: 'Kanpur Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 5450, previousPrice: 5340 },
  { crop: 'Onion', mandi: 'Nashik Hub', location: 'Maharashtra', unit: 'Quintal', unitPrice: 2600, previousPrice: 2520 },
  { crop: 'Tomato', mandi: 'Sitapur Mandi', location: 'Uttar Pradesh', unit: 'Quintal', unitPrice: 1950, previousPrice: 1975 },
  { crop: 'Soybean', mandi: 'Indore Mandi', location: 'Madhya Pradesh', unit: 'Quintal', unitPrice: 4600, previousPrice: 4505 },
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
  const lastUpdated = '2026-01-01T00:00:00.000Z';
  res.json({
    success: true,
    rates: rates.map(rate => ({ ...rate, price: rate.unitPrice, change: rate.unitPrice - rate.previousPrice, trend: rate.unitPrice >= rate.previousPrice ? 'up' : 'down', lastUpdated, isDemo: true })),
    source: 'sample', isLive: false, lastUpdated,
    label: 'Sample data — not live government market information',
    officialUrl: 'https://agmarknet.gov.in/',
  });
}));

export default router;
