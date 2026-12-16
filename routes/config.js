import { Router } from 'express';
import { isFirebaseConfigured } from '../config/firebase.js';

const router = Router();

router.get('/public', (req, res) => {
  const env = req.app.locals.env;
  const demoAuthEnabled = env.NODE_ENV !== 'production' && (env.DEMO_AUTH_ENABLED === 'true' || env.ALLOW_DEMO_AUTH === 'true');
  res.json({
    success: true,
    demoAuthEnabled,
    demoAuthAllowed: demoAuthEnabled,
    integrations: {
      gemini: Boolean(env.GEMINI_API_KEY),
      whatsapp: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
      mandi: Boolean(env.MANDI_API_URL),
    },
    firebase: {
      configured: isFirebaseConfigured(env),
      config: {
        apiKey: env.FIREBASE_WEB_API_KEY || env.VITE_FIREBASE_API_KEY || '',
        authDomain: env.FIREBASE_WEB_AUTH_DOMAIN || env.VITE_FIREBASE_AUTH_DOMAIN || '',
        projectId: env.FIREBASE_WEB_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || env.FIREBASE_PROJECT_ID || '',
        appId: env.FIREBASE_WEB_APP_ID || env.VITE_FIREBASE_APP_ID || '',
        messagingSenderId: env.FIREBASE_WEB_MESSAGING_SENDER_ID || env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      },
    },
    payments: {
      online: false,
      mode: 'demo',
      label: 'Demo order confirmation — no online payment collected',
    },
    mandi: {
      providerConfigured: Boolean(env.MANDI_API_URL),
    },
  });
});

export default router;
