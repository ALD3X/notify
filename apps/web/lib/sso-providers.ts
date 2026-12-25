import type { SsoLink } from './types';

export type ProviderId = 'microsoft' | 'google' | 'other';

const MICROSOFT = 'https://login.microsoftonline.com/';
const GOOGLE = 'https://accounts.google.com';

export const providerOf = ({ issuer }: Pick<SsoLink, 'issuer'>): ProviderId =>
  issuer.startsWith(MICROSOFT) ? 'microsoft' : issuer === GOOGLE ? 'google' : 'other';

/** L'annuaire de l'entreprise, dans l'adresse de Microsoft. */
export const tenantOf = (issuer: string) =>
  issuer.startsWith(MICROSOFT) ? issuer.slice(MICROSOFT.length).split('/')[0] : '';

/** address : l'annuaire chez Microsoft, l'adresse complète ailleurs. */
export const issuerOf = (provider: ProviderId, address: string) =>
  provider === 'google'
    ? GOOGLE
    : provider === 'microsoft'
      ? `${MICROSOFT}${encodeURIComponent(address)}/v2.0`
      : address;

/** Ce qu'a donné un essai de connexion. Les autres mots de l'adresse sont ignorés. */
export const OUTCOMES = {
  ok: null,
  other_account: null,
  canceled: 'Vous avez arrêté la connexion. Recommencez quand vous voulez.',
  failed: "La connexion n'a pas abouti. Recommencez.",
  secret:
    "Le fournisseur refuse le secret client. Revenez à l'étape précédente et copiez sa valeur, et non son identifiant.",
  outside:
    "Ce compte n'est pas garanti par l'entreprise : c'est un compte personnel ou invité. Recommencez avec un compte de l'entreprise.",
  other:
    "Les mots de passe sont désactivés : essayez avec votre propre compte, à l'adresse de votre accès. Sinon, vous pourriez ne plus pouvoir entrer.",
  down: 'Le fournisseur ne répond pas. Réessayez dans un instant.',
} as const;
export type Outcome = keyof typeof OUTCOMES;

export const readOutcome = (value: unknown): Outcome | null =>
  typeof value === 'string' && Object.hasOwn(OUTCOMES, value) ? (value as Outcome) : null;
