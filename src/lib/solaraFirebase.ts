import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const solaraConfig = {
  apiKey: import.meta.env.VITE_SOLARA_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_SOLARA_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_SOLARA_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_SOLARA_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_SOLARA_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_SOLARA_FIREBASE_APP_ID,
};

const existingSolaraApp = getApps().find((a) => a.name === 'solara');
const solaraApp: FirebaseApp = existingSolaraApp
  ? getApp('solara')
  : initializeApp(solaraConfig, 'solara');

export const solaraAuth = getAuth(solaraApp);
export const solaraDb = getFirestore(solaraApp);

const solaraGoogleProvider = new GoogleAuthProvider();
solaraGoogleProvider.setCustomParameters({ prompt: 'select_account' });

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export async function connectSolaraWithGoogle(): Promise<User | null> {
  try {
    const cred = await signInWithPopup(solaraAuth, solaraGoogleProvider);
    return cred.user;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';

    if (POPUP_FALLBACK_CODES.has(code)) {
      await signInWithRedirect(solaraAuth, solaraGoogleProvider);
      return null;
    }
    throw err;
  }
}

export async function disconnectSolara(): Promise<void> {
  await signOut(solaraAuth);
}

export function subscribeSolaraAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(solaraAuth, callback);
}
