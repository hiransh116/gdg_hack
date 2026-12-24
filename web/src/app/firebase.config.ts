import type { FirebaseOptions } from 'firebase/app';

// Public Firebase web configuration. Authorization is enforced by Firestore rules.
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyAv__d7eNI-ODeOKUcIPaNDkp1U7GUZfzU',
  authDomain: 'cartsync-hacksync-7f26.firebaseapp.com',
  projectId: 'cartsync-hacksync-7f26',
  appId: '1:359680588096:web:8e502f4798d66bdd9822a5',
};

// Spark plan uses hosted Auth and Firestore with Functions on this laptop.
export const firebaseEmulators = { auth: false, firestore: false, functions: true, functionsPort: 5002 };
