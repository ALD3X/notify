import type { FirebaseLink, Platform } from './types';

export const platformName: Record<Platform, string> = {
  web: 'Navigateur',
  android: 'Android',
  ios: 'iPhone',
};

export const findApp = (firebase: FirebaseLink | null, platform: Platform) =>
  firebase?.apps.find((app) => app.platform === platform);

export const KEYS_URL =
  'https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk';

/** La page des certificats Web Push et des clés APNs. */
export const cloudMessagingUrl = (project: string) =>
  `https://console.firebase.google.com/project/${project}/settings/cloudmessaging`;
