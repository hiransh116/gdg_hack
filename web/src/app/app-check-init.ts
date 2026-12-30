import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseConfig, firebaseEmulators, appCheckSiteKey } from './firebase.config';
export function initializeProtection() {
  if (appCheckSiteKey && !firebaseEmulators.auth)
    initializeAppCheck(initializeApp(firebaseConfig), {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
}
