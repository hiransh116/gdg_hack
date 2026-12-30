import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideAppInitializer } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAppInitializer(()=>import('./app-check-init').then(m=>m.initializeProtection())),
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes)
  ]
};
