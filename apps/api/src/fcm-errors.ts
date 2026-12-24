import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException } from '@nestjs/common';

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

const KEY_PROBLEMS: Record<string, { reason: string; setting: 'project' | 'apns' }> = {
  'messaging/third-party-auth-error': {
    reason: 'clé APNs (iPhone) ou clé Web Push (navigateur) absente ou révoquée dans Firebase',
    setting: 'apns',
  },
  'messaging/mismatched-credential': {
    reason: "le compte de service n'est pas celui du projet Firebase de cette app",
    setting: 'project',
  },
};

export interface FcmError {
  /** messaging/… ou app/… pour Firebase, ENOTFOUND et consorts pour le réseau. */
  code: string;
  message?: string;
}

/** Que faire après une erreur Firebase, et quoi afficher dans le dashboard. */
export interface Diagnosis {
  gone: boolean;
  retry: boolean;
  reason: string;
  /**
   * Un réglage est en cause, les prochains push échoueront aussi : ceux de tout le projet,
   * ou seulement ceux qui passent par Apple ou par le navigateur.
   */
  setting?: 'project' | 'apns';
}

export function diagnose(error?: FcmError): Diagnosis {
  const code = error?.code ?? 'messaging/unknown-error';
  const message = error?.message ?? '';
  if (GONE.has(code)) return { gone: true, retry: false, reason: code };

  const refused = KEY_REFUSED.find(([pattern]) => pattern.test(message));
  if (refused) return { gone: false, retry: false, reason: refused[1], setting: 'project' };

  const problem = KEY_PROBLEMS[code];
  return {
    gone: false,
    retry: RETRYABLE.has(code) || /^E[A-Z]/.test(code),
    reason: `${problem?.reason ?? message.slice(0, 300)} (${code})`,
    ...(problem && { setting: problem.setting }),
  };
}

export const NO_ANSWER = 'Google ne répond pas. Réessayez dans un instant.';

/** L'erreur en une phrase, pour l'afficher telle quelle dans le dashboard. */
export function explain(error: unknown, what: string) {
  const { gone, retry, reason } = diagnose(error as FcmError);
  if (gone) {
    return new BadRequestException(
      'Google ne reconnaît pas encore cet appareil. Réessayez dans un instant.',
    );
  }
  return new BadRequestException(retry ? NO_ANSWER : `Google refuse ${what} : ${reason}.`);
}

/** Quand Google est injoignable, le SDK peut attendre plusieurs minutes. Ici, 8 s. */
export function orTimeout<T>(call: Promise<T>): Promise<T> {
  const timeout = sleep(8_000, undefined, { ref: false }).then(() => {
    throw { code: 'app/network-timeout' } satisfies FcmError;
  });
  return Promise.race([call, timeout]);
}
