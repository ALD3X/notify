import { defineConfig } from 'playwright/test';
import { DASHBOARD, STATE } from './settings.ts';

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  workers: 2,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: DASHBOARD,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // Une étape qui apparaît en fondu n'a pas encore ses vraies couleurs.
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure', // tout le déroulé d'un test raté, à ouvrir dans le navigateur
  },
  webServer: { command: 'node service.ts', url: STATE, timeout: 60_000 },
});
