import 'server-only';
import { origin } from './origin';

/** Garde de quoi reconnaître la personne à son retour, le temps qu'elle s'identifie. */
export const SSO_COOKIE = 'notify_sso';
export const SSO_SECONDS = 600;

/** L'adresse à déclarer chez le fournisseur. */
export const callbackUrl = async () => `${await origin()}/login/sso/callback`;
