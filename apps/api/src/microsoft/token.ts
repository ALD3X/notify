import { MailError, networkCode } from '../mail-error.js';
import { graph, NAME, read, wait } from '../microsoft.js';

/** L'inscription du service dans l'annuaire Microsoft de l'entreprise. */
export interface Registration {
  tenant: string;
  clientId: string;
  secret: string;
}

/** De quoi appeler Microsoft pendant une heure environ. */
export interface Token {
  value: string;
  /** En secondes. */
  lifetime: number;
  /** Le service dans l'annuaire : les commandes d'Exchange le désignent ainsi. */
  objectId: string | null;
  /** Il peut écrire depuis toutes les boîtes, et pas seulement celles choisies dans Exchange. */
  everywhere: boolean;
}

const login = () => process.env.MICROSOFT_LOGIN_URL || 'https://login.microsoftonline.com';

/** Les refus qu'une personne peut corriger, d'après le numéro que donne Microsoft. */
const REFUSALS: Record<number, string> = {
  90002: "cet annuaire n'existe pas. Vérifiez l'ID de l'annuaire",
  900023: "cet annuaire n'existe pas. Vérifiez l'ID de l'annuaire",
  700016: "l'inscription n'existe pas dans cet annuaire. Vérifiez l'ID d'application",
  7000112: "l'inscription est désactivée",
  7000215: "le secret est faux. Copiez la colonne « Valeur », et non « ID de secret »",
  7000222: 'le secret a expiré. Créez-en un autre',
};

interface TokenAnswer {
  access_token: string;
  expires_in: number;
  error_description?: string;
  error_codes?: number[];
}

/** Échange le secret contre un jeton, ou lève une MailError. Rien n'est encore envoyé. */
export async function requestToken({ tenant, clientId, secret }: Registration): Promise<Token> {
  let res: Response;
  let answer: Partial<TokenAnswer>;
  try {
    res = await fetch(`${login()}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: secret,
        scope: `${graph()}/.default`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    answer = (await res.json().catch(() => ({}))) as Partial<TokenAnswer>;
  } catch (e) {
    throw new MailError(`${NAME} est injoignable (${networkCode(e)})`, 'unreachable');
  }
  if (res.ok && answer.access_token) {
    return { value: answer.access_token, lifetime: answer.expires_in ?? 0, ...read(answer.access_token) };
  }
  if (res.status >= 500 || res.status === 429) {
    throw new MailError(`${NAME} est en panne (${res.status})`, 'busy', {
      status: res.status,
      retryAfter: wait(res),
    });
  }
  const known = answer.error_codes?.map((code) => REFUSALS[code]).find(Boolean);
  const reason = known ?? answer.error_description?.split(/\s+Trace ID/)[0].slice(0, 300);
  // Un secret se remplace dans le dashboard : les emails attendent le nouveau, puis repartent.
  throw new MailError(`${NAME} refuse le service : ${reason ?? `réponse ${res.status}`}`, 'busy', {
    status: res.status,
    setting: 'key',
  });
}
