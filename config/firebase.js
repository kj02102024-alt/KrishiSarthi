import admin from 'firebase-admin';

export function isFirebaseConfigured(env = process.env) {
  const privateKey = env.FIREBASE_PRIVATE_KEY || '';
  return Boolean(
    env.FIREBASE_PROJECT_ID
    && env.FIREBASE_CLIENT_EMAIL
    && privateKey.length > 100
    && !/YOUR_KEY_HERE|REDACTED|your-private-key/i.test(privateKey)
  );
}

function firebaseApp(env) {
  const existing = admin.apps.find((app) => app?.name === `krishisarthi-${env.FIREBASE_PROJECT_ID}`)
    || admin.apps[0];
  if (existing) return existing;
  return admin.initializeApp({
    credential: admin.credential.cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }),
    projectId: env.FIREBASE_PROJECT_ID,
  }, `krishisarthi-${env.FIREBASE_PROJECT_ID}`);
}

export function createFirebaseVerifier(env = process.env) {
  if (!isFirebaseConfigured(env)) return null;
  return async (idToken) => {
    const decoded = await firebaseApp(env).auth().verifyIdToken(idToken, true);
    return decoded;
  };
}

// Kept as a compatibility export. Firestore is deliberately never initialized.
const db = null;
export { admin, db };
