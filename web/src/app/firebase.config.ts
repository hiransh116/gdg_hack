import type { FirebaseOptions } from 'firebase/app';

// Public Firebase web configuration. Authorization is enforced by Firestore rules.
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyAv__d7eNI-ODeOKUcIPaNDkp1U7GUZfzU',
  authDomain: 'cartsync-hacksync-7f26.firebaseapp.com',
  projectId: 'cartsync-hacksync-7f26',
  appId: '1:359680588096:web:8e502f4798d66bdd9822a5',
};

// Shared Spark deployment uses hosted Auth and validated Firestore transactions.
export const firebaseEmulators = { auth: false, firestore: false, functions: false, functionsPort: 5002 };

// Public site key; never put reCAPTCHA secrets or debug tokens here.
export const appCheckSiteKey = '6LeSbVQuAAAAAH_RTIOgW5uciMKhrY56FI5fq-ql';
// Keep blank until the trusted HTTPS payment API and worker pass test-mode acceptance.
export const paymentsApiUrl = '';
