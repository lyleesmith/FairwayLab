// Firebase configuration for FairwayLab
// Replace the placeholder values below with your own Firebase Web App config from:
// Firebase Console -> Project Settings -> General -> Your apps -> Web app (</>)

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBQgXoEfnUf2NO1M3DdXXLggGFiBFIBzKM',
  authDomain: 'fairwaylab-51499.firebaseapp.com',
  projectId: 'fairwaylab-51499',
  storageBucket: 'fairwaylab-51499.firebasestorage.app',
  messagingSenderId: '126072015211',
  appId: '1:126072015211:web:677ec2089150e881e1e42e',
  measurementId: 'G-NJ62TLFGFZ',
};

export const APP_CHECK_CONFIG = {
  // Set enabled: true once Fraud Defense / reCAPTCHA Enterprise token exchange is verified
  enabled: false,
  provider: 'enterprise',
  siteKey: '6LeWiz4uAAAAAHoj7A1u-rsY3f8k1DueW95cuyvY',
};

export function isAppCheckConfigured() {
  return (
    Boolean(APP_CHECK_CONFIG.enabled) &&
    Boolean(APP_CHECK_CONFIG.siteKey) &&
    !APP_CHECK_CONFIG.siteKey.startsWith('YOUR_')
  );
}

export function isFirebaseConfigured() {
  return (
    Boolean(FIREBASE_CONFIG.apiKey) &&
    !FIREBASE_CONFIG.apiKey.startsWith('YOUR_') &&
    Boolean(FIREBASE_CONFIG.projectId) &&
    !FIREBASE_CONFIG.projectId.startsWith('YOUR_')
  );
}
