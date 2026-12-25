/** L'abonnement d'un navigateur, tel que PushSubscription le décrit. */
export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface Device {
  id: string;
  name: string;
  addedAt: Date;
}

export const DAY = 24 * 3600;

/**
 * Les services de push des navigateurs. L'adresse vient du navigateur de la personne : sans
 * cette liste, elle pourrait faire appeler n'importe quelle adresse du réseau par l'API.
 */
export const PUSH_SERVICES = ['googleapis.com', 'google.com', 'mozilla.com', 'apple.com', 'windows.com'];

export const isPushService = (endpoint: string): boolean => {
  const url = URL.parse(endpoint);
  return (
    url?.protocol === 'https:' &&
    PUSH_SERVICES.some((domain) => url.hostname.endsWith(`.${domain}`))
  );
};
