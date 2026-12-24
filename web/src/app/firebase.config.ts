import type { FirebaseOptions } from 'firebase/app';

// Paste the public web app configuration from Firebase project settings here.
// API keys for Firebase web apps identify the project. Access is enforced by rules.
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'demo-cartsync-key',
  authDomain: 'demo-cartsync.firebaseapp.com',
  projectId: 'demo-cartsync',
  appId: '1:123456789:web:cartsync',
};

// Local Auth, Firestore and Functions emulators, started with firebase emulators:start.
export const useFirebaseEmulators = true;
