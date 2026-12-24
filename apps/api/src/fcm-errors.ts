// L'app a été désinstallée, ou l'identifiant a été renouvelé.
const GONE = new Set([
  'messaging/installation-id-not-registered',
  'messaging/registration-token-not-registered',
]);

const RETRYABLE = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
  'messaging/unknown-error',
  'app/network-error',
  'app/network-timeout',
  'app/invalid-credential', // aussi renvoyé quand Google est injoignable
]);

// Ces cas ne se distinguent que par le message de Google, le code varie ou se partage.
const KEY_REFUSED: [RegExp, string][] = [
  [/reasonable timeframe/, "l'horloge du serveur est déréglée"],
  [/invalid_grant/, 'compte de service Firebase révoqué ou supprimé'],
  [
    /has not been used in project|is disabled/,
    "l'API Firebase Cloud Messaging est désactivée dans ce projet Google Cloud",
  ],
  [/Permission .* denied/, "ce compte de service n'a pas le droit d'envoyer des push"],
];

const KEY_PROBLEMS: Record<string, string> = {
  'messaging/third-party-auth-error':
    'clé APNs absente ou révoquée dans la console Firebase',
  'messaging/mismatched-credential':
    "le compte de service n'est pas celui du projet Firebase de cette app",
};

export interface FcmError {
  code: string;
  message?: string;
}

/** Que faire après une erreur Firebase, et quoi afficher dans le dashboard. */
export function diagnose(error?: FcmError) {
  const code = error?.code ?? 'messaging/unknown-error';
  const message = error?.message ?? '';
  if (GONE.has(code)) return { gone: true, retry: false, reason: code };

  const refused = KEY_REFUSED.find(([pattern]) => pattern.test(message));
  if (refused) return { gone: false, retry: false, reason: refused[1] };

  const reason = `${KEY_PROBLEMS[code] ?? message.slice(0, 300)} (${code})`;
  return { gone: false, retry: RETRYABLE.has(code), reason };
}
