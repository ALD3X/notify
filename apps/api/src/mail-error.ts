/**
 * - unreachable : la connexion n'a pas abouti, rien n'a été reçu ;
 * - unconfirmed : pas de réponse, l'email est peut-être parti ;
 * - busy : à réessayer plus tard ;
 * - refused : réessayer ne changerait rien.
 */
export type Failure = 'unreachable' | 'unconfirmed' | 'busy' | 'refused';

interface Details {
  /** Réponse HTTP de SendGrid ou de Microsoft. */
  status?: number;
  /** Le réglage en cause, et non cet email : la clé du service, ou l'adresse d'envoi. */
  setting?: 'key' | 'sender';
  /** Secondes à attendre avant de réessayer, si c'est imposé. */
  retryAfter?: number;
}

export class MailError extends Error {
  readonly status?: number;
  readonly setting?: Details['setting'];
  readonly retryAfter?: number;

  constructor(
    message: string,
    readonly failure: Failure,
    { status, setting, retryAfter }: Details = {},
  ) {
    super(message);
    this.status = status;
    this.setting = setting;
    this.retryAfter = retryAfter;
  }
}

/** Une erreur finit dans le journal et dans des alertes : sans adresse d'utilisateur. */
export const withoutAddresses = (text: string) =>
  text.replace(/<?[^\s<>]+@[^\s<>]+>?/g, '(adresse)');

/** Rien n'a été envoyé : la connexion elle-même a échoué. */
const NOT_CONNECTED = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Pourquoi un fetch n'a pas eu de réponse : ECONNRESET, TimeoutError... */
export function networkCode(e: unknown): string {
  const { name, cause } = e as Error & { cause?: { code?: string } };
  return cause?.code ?? name;
}

/** Un envoi resté sans réponse. L'email est peut-être parti. */
export function noAnswer(e: unknown, service: string): MailError {
  const code = networkCode(e);
  return NOT_CONNECTED.has(code)
    ? new MailError(`${service} est injoignable (${code})`, 'unreachable')
    : new MailError(`${service} n'a pas confirmé l'envoi (${code})`, 'unconfirmed');
}
