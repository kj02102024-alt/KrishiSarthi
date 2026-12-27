import { Router } from 'express';
import { getOtpProviderStatus } from '../services/otpService.js';
import { getWhatsAppConfigStatus } from '../services/whatsappService.js';
import { getGeminiConfigStatus } from '../services/geminiService.js';
import { getPresentationModeStatus } from '../services/otpService.js';
import { PAYMENT_LABEL } from '../utils/orders.js';

const router = Router();

router.get('/public', (req, res) => {
  const env = req.app.locals.env;
  const demoAuthEnabled = env.NODE_ENV !== 'production' && (env.DEMO_AUTH_ENABLED === 'true' || env.ALLOW_DEMO_AUTH === 'true');
  const otp = getOtpProviderStatus(env);
  const whatsapp = getWhatsAppConfigStatus();
  const gemini = getGeminiConfigStatus();
  const presentation = getPresentationModeStatus(env);

  res.json({
    success: true,
    demoAuthEnabled,
    demoAuthAllowed: demoAuthEnabled,
    presentation,
    otp,
    integrations: {
      gemini: gemini.configured,
      whatsapp: whatsapp.configured,
      whatsappWebhookReady: whatsapp.verifyTokenConfigured && whatsapp.appSecretConfigured,
      mandi: Boolean(env.MANDI_API_URL),
    },
    payments: {
      online: false,
      mode: 'demo',
      label: PAYMENT_LABEL,
    },
  });
});

export default router;
