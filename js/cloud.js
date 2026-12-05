// Firebase Auth + Cloud Firestore real-time sync (zero-build ESM via Google CDN)
import {
  APP_CHECK_CONFIG,
  FIREBASE_CONFIG,
  isAppCheckConfigured,
  isFirebaseConfigured,
} from './firebase-config.js';

export const SDK_VERSION = '13.4.0';
export const CDN_BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;

let sdk = null;
let app = null;
let appCheck = null;
let appCheckInitError = null;
let auth = null;
let db = null;
let initPromise = null;
let unsubscribeBag = null;
let saveTimer = null;

export function getFirebaseApp() {
  return app;
}

export function getFirebaseAppCheck() {
  return appCheck;
}

export function getAppCheckInitError() {
  return appCheckInitError;
}

/**
 * Ensure a valid App Check token is available (optionally force-refreshing stale tokens).
 */
export async function refreshAppCheckToken(forceRefresh = false) {
  if (!appCheck) return null;
  const appCheckMod = await import(`${CDN_BASE}/firebase-app-check.js`);
  const res = await appCheckMod.getToken(appCheck, forceRefresh);
  return res?.token || null;
}

/**
 * Safe diagnostic helper (triggered only by ?testAppCheck=1) to verify Fraud Defense /
 * reCAPTCHA Enterprise token exchange without impacting normal site usage.
 */
export async function testAppCheckToken() {
  if (!app) {
    await initCloud();
  }
  if (!app || !APP_CHECK_CONFIG.siteKey) {
    return { ok: false, code: 'no-site-key', message: 'Missing App Check siteKey in firebase-config.js' };
  }
  try {
    const host = window.location?.hostname || '';
    if (host === 'localhost' || host === '127.0.0.1') {
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    const appCheckMod = await import(`${CDN_BASE}/firebase-app-check.js`);
    if (!appCheck) {
      const provider =
        APP_CHECK_CONFIG.provider === 'v3'
          ? new appCheckMod.ReCaptchaV3Provider(APP_CHECK_CONFIG.siteKey)
          : new appCheckMod.ReCaptchaEnterpriseProvider(APP_CHECK_CONFIG.siteKey);
      appCheck = appCheckMod.initializeAppCheck(app, {
        provider,
        isTokenAutoRefreshEnabled: true,
      });
    }
    const res = await appCheckMod.getToken(appCheck, true);
    if (res && res.token) {
      return { ok: true, tokenLength: res.token.length };
    }
    return { ok: false, code: 'empty-token', message: 'App Check returned an empty token.' };
  } catch (err) {
    return {
      ok: false,
      code: err?.code || 'unknown',
      message: err?.message || String(err),
    };
  }
}

/**
 * Dynamically load Firebase modular SDK only when config is present.
 * Keeps Local / Guest mode instant and completely functional offline.
 */
export async function initCloud() {
  if (!isFirebaseConfigured()) {
    return { configured: false };
  }

  if (app && auth && db) {
    return { configured: true, auth, db, appCheck };
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${CDN_BASE}/firebase-app.js`),
      import(`${CDN_BASE}/firebase-auth.js`),
      import(`${CDN_BASE}/firebase-firestore.js`),
    ]);

    sdk = { appMod, authMod, fsMod };
    app = appMod.initializeApp(FIREBASE_CONFIG);

    // Initialize Firebase App Check (reCAPTCHA Enterprise or v3) before backend service calls
    if (isAppCheckConfigured()) {
      try {
        const host = window.location?.hostname || '';
        if (host === 'localhost' || host === '127.0.0.1') {
          self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        }
        const appCheckMod = await import(`${CDN_BASE}/firebase-app-check.js`);
        const provider =
          APP_CHECK_CONFIG.provider === 'v3'
            ? new appCheckMod.ReCaptchaV3Provider(APP_CHECK_CONFIG.siteKey)
            : new appCheckMod.ReCaptchaEnterpriseProvider(APP_CHECK_CONFIG.siteKey);
        appCheck = appCheckMod.initializeAppCheck(app, {
          provider,
          isTokenAutoRefreshEnabled: true,
        });
        appCheckInitError = null;
      } catch (err) {
        appCheckInitError = err;
        console.warn('Firebase App Check init note:', err?.message || err);
      }
    }

    auth = authMod.getAuth(app);

    // Use persistent local cache so edits work offline at the range/course and auto-sync back online
    try {
      db = fsMod.initializeFirestore(app, {
        localCache: fsMod.persistentLocalCache({
          tabManager: fsMod.persistentMultipleTabManager(),
        }),
      });
    } catch {
      db = fsMod.getFirestore(app);
    }

    // Handle mobile redirect sign-in results silently if returning from Google redirect
    try {
      await authMod.getRedirectResult(auth);
    } catch (err) {
      console.warn('Redirect sign-in note:', err?.code || err);
    }

    return { configured: true, auth, db, appCheck };
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export function onAuthChange(callback) {
  if (!auth || !sdk) return () => {};
  return sdk.authMod.onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  if (!auth || !sdk) throw new Error('Firebase is not configured yet.');
  const provider = new sdk.authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await sdk.authMod.signInWithPopup(auth, provider);
  } catch (err) {
    // Fallback to redirect on mobile browsers that block popups
    if (
      err?.code === 'auth/popup-blocked' ||
      err?.code === 'auth/operation-not-supported-in-this-environment'
    ) {
      return sdk.authMod.signInWithRedirect(auth, provider);
    }
    throw err;
  }
}

export async function signInWithEmail(email, password) {
  if (!auth || !sdk) throw new Error('Firebase is not configured yet.');
  return sdk.authMod.signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithEmail(email, password, displayName = '') {
  if (!auth || !sdk) throw new Error('Firebase is not configured yet.');
  const cred = await sdk.authMod.createUserWithEmailAndPassword(auth, email, password);
  if (displayName && cred.user) {
    await sdk.authMod.updateProfile(cred.user, { displayName });
  }
  return cred;
}

export async function sendPasswordReset(email) {
  if (!auth || !sdk) throw new Error('Firebase is not configured yet.');
  return sdk.authMod.sendPasswordResetEmail(auth, email);
}

export async function signOutUser() {
  stopBagSubscription();
  if (!auth || !sdk) return;
  return sdk.authMod.signOut(auth);
}

export function stopBagSubscription() {
  if (unsubscribeBag) {
    unsubscribeBag();
    unsubscribeBag = null;
  }
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}

/**
 * Subscribe to the signed-in user's personal Firestore bag document (`users/{uid}/bags/default`).
 */
export function subscribeToUserBag(uid, { onRemoteData, onFirstTimeEmpty, onError }) {
  stopBagSubscription();
  if (!db || !sdk || !uid) return;

  const docRef = sdk.fsMod.doc(db, 'users', uid, 'bags', 'default');
  let handledInitial = false;

  unsubscribeBag = sdk.fsMod.onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        handledInitial = true;
        const data = snap.data();
        if (data && Array.isArray(data.clubs)) {
          onRemoteData({
            clubs: data.clubs,
            settings: data.settings || {},
            updatedAt: data.updatedAt || null,
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
        }
      } else if (!handledInitial) {
        handledInitial = true;
        onFirstTimeEmpty();
      }
    },
    (err) => {
      console.error('Firestore bag subscription error:', err);
      if (onError) onError(err);
    }
  );
}

/**
 * Debounced save of the signed-in user's bag to Firestore.
 */
export function queueSaveUserBag(uid, bagState, { onSaving, onSaved, onError } = {}) {
  if (!db || !sdk || !uid) return;
  if (saveTimer) clearTimeout(saveTimer);
  if (onSaving) onSaving();

  saveTimer = setTimeout(async () => {
    try {
      const docRef = sdk.fsMod.doc(db, 'users', uid, 'bags', 'default');
      await sdk.fsMod.setDoc(
        docRef,
        {
          clubs: bagState.clubs,
          settings: bagState.settings,
          updatedAt: sdk.fsMod.serverTimestamp(),
        },
        { merge: true }
      );
      if (onSaved) onSaved();
    } catch (err) {
      console.error('Firestore save error:', err);
      if (onError) onError(err);
    }
  }, 450);
}

/**
 * Publish a read-only snapshot of the current bag to `sharedBags/{shareId}` so a friend or coach
 * can view your Driving Range & Greens at `?share={shareId}` without modifying your data.
 */
export async function publishSharedBag(user, bagState, ownerLabel = '') {
  if (!db || !sdk || !user) {
    throw new Error('Sign in with Firebase first to publish a live shared bag link.');
  }
  // Deterministic per-user share ID so re-sharing updates the same link cleanly
  const shareId = `bag-${user.uid.slice(0, 10).toLowerCase()}`;
  const docRef = sdk.fsMod.doc(db, 'sharedBags', shareId);
  const rawOwnerName = (ownerLabel || user.displayName || user.email?.split('@')[0] || 'Golfer').trim();
  const safeOwnerName = (rawOwnerName || 'Golfer').slice(0, 80);
  await sdk.fsMod.setDoc(docRef, {
    ownerUid: user.uid,
    ownerName: safeOwnerName,
    clubs: bagState.clubs.slice(0, 30),
    settings: bagState.settings,
    updatedAt: sdk.fsMod.serverTimestamp(),
  });
  return shareId;
}

/**
 * Load a shared read-only bag snapshot by shareId (`?share=...`).
 */
export async function fetchSharedBag(shareId) {
  if (!db || !sdk || !shareId) return null;
  const docRef = sdk.fsMod.doc(db, 'sharedBags', shareId);
  const snap = await sdk.fsMod.getDoc(docRef);
  if (!snap.exists()) return null;
  return snap.data();
}

export function formatAuthError(err) {
  const code = err?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
    return 'Incorrect email or password.';
  }
  if (code.includes('email-already-in-use')) {
    return 'An account with that email already exists. Try signing in instead.';
  }
  if (code.includes('weak-password')) {
    return 'Password must be at least 6 characters.';
  }
  if (code.includes('invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Sign-in popup was closed before finishing.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'Add this domain to Firebase Console → Authentication → Settings → Authorized domains.';
  }
  return err?.message || 'Authentication failed. Please try again.';
}
