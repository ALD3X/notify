import { createTransport } from 'nodemailer';
import { type Mail, MailError, networkCode, noAnswer, patience, withoutAddresses } from './mail.js';
import { toMessage } from './mime.js';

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

const NAME = 'Microsoft 365';
const login = () => process.env.MICROSOFT_LOGIN_URL || 'https://login.microsoftonline.com';
const graph = () => process.env.MICROSOFT_GRAPH_URL || 'https://graph.microsoft.com';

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

/** Ce que le jeton dit du service. Microsoft peut en changer la forme : rien n'en dépend. */
function read(token: string): Pick<Token, 'objectId' | 'everywhere'> {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as {
      oid?: string;
      roles?: string[];
    };
    return { objectId: claims.oid ?? null, everywhere: claims.roles?.includes('Mail.Send') ?? false };
  } catch {
    return { objectId: null, everywhere: false };
  }
}

const wait = (res: Response) => Number(res.headers.get('retry-after')) || undefined;

const writer = createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

/** Envoie un email depuis une boîte, où il reste dans les éléments envoyés. */
export async function sendByMicrosoft(token: string, mailbox: string, mail: Mail): Promise<void> {
  // En MIME, et non en JSON : lui seul accepte une version texte et le bouton « Se désinscrire ».
  const { message: mime } = await writer.sendMail(toMessage(mail));
  const user = encodeURIComponent(mailbox).replace('%40', '@');
  let res: Response;
  try {
    res = await fetch(`${graph()}/v1.0/users/${user}/sendMail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      body: (mime as Buffer).toString('base64'),
      signal: AbortSignal.timeout(patience(mail)),
    });
  } catch (e) {
    throw noAnswer(e, NAME);
  }
  if (res.ok) return;

  const { status } = res;
  const { code, message: detail } = explain(await res.text());
  const reason = `${NAME} ${status} : ${withoutAddresses(detail)}${code && ` (${code})`}`;
  if (status === 429 || status >= 500) {
    throw new MailError(reason, 'busy', { status, retryAfter: wait(res) });
  }
  const cause = REFUSED_MAILBOX[status];
  if (!cause) throw new MailError(reason, 'refused', { status });
  throw new MailError(`${cause} (${code || status})`, 'refused', { status, setting: 'sender' });
}

/** Les réponses qui concernent la boîte d'où part l'email, et non son destinataire. */
const REFUSED_MAILBOX: Record<number, string | undefined> = {
  401: `${NAME} ne laisse pas le service écrire depuis cette boîte`,
  403: `${NAME} ne laisse pas le service écrire depuis cette boîte`,
  404: `${NAME} ne trouve pas cette boîte`,
};

/** Microsoft détaille ses erreurs en JSON : { error: { code, message } }. */
function explain(body: string): { code: string; message: string } {
  try {
    const { code, message } = (JSON.parse(body) as { error: { code: string; message: string } }).error;
    return { code, message: message.replace(/\.$/, '').slice(0, 300) };
  } catch {
    return { code: '', message: body.slice(0, 300) || 'sans explication' };
  }
}
