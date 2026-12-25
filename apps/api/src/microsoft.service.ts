import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from './config.js';
import { type Mail, MailError } from './mail.js';
import { type Registration, requestToken, sendByMicrosoft, type Token } from './microsoft.js';
import { escapeHtml } from './render.js';
import { SecretBox } from './secret-box.js';

/** Ce que le dashboard montre de l'inscription. Son secret ne ressort jamais. */
export interface MicrosoftLink {
  tenant: string;
  clientId: string;
  objectId: string | null;
  /** Il peut écrire depuis toutes les boîtes de l'entreprise. */
  everywhere: boolean;
  /** Le dernier essai réussi. */
  testedAt: Date | null;
  /** AAAA-MM-JJ */
  expiresOn: string;
  savedAt: Date;
  savedBy: string;
}

export interface RegistrationInput {
  tenant: string;
  clientId: string;
  /** Absent : celui déjà déposé, pour corriger le reste. */
  secret?: string;
  expiresOn: string;
}

const OWNER = 'microsoft 365'; // une app ne peut pas porter ce nom : il contient une espace
const EARLY = 5 * 60; // secondes : un jeton se renouvelle un peu avant sa fin
const BURST = 4; // le nombre d'envois que Microsoft accepte en même temps pour une boîte

/** SQL : le message (alias n) de l'app (alias a) passe par Microsoft 365. */
export const BY_MICROSOFT =
  "(n.channel = 'email' AND (n.sender IS NOT NULL OR a.email_provider = 'microsoft'))";

/** Les emails qui partent de la boîte d'une personne ou d'une adresse partagée. */
@Injectable()
export class MicrosoftService {
  private readonly box = SecretBox.fromEnv();
  private held?: { savedAt: number; until: number; token: Promise<Token> };

  /**
   * Secondes entre deux emails d'une même boîte, une fois les premiers partis à la suite. Une
   * minute n'en compte ainsi jamais plus de 30, la limite de Microsoft.
   */
  step = 60 / (30 - BURST);

  constructor(private readonly db: Pool) {}

  /** Sans ENCRYPTION_KEY, le dashboard ne peut pas garder de clé. */
  get canSave() {
    return this.box !== null;
  }

  async link(): Promise<MicrosoftLink | null> {
    const { rows } = await this.db.query<MicrosoftLink>(
      `SELECT tenant, client_id AS "clientId", object_id AS "objectId", everywhere,
         tested_at AS "testedAt", to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn",
         saved_at AS "savedAt", saved_by AS "savedBy"
       FROM microsoft`,
    );
    return rows[0] ?? null;
  }

  /** Vérifie l'inscription auprès de Microsoft, puis la garde chiffrée. */
  async save({ tenant, clientId, expiresOn, ...input }: RegistrationInput, savedBy: string) {
    if (!this.box) {
      throw new BadRequestException(
        "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.",
      );
    }
    const { rows } = await this.db.query<{ past: boolean }>(
      'SELECT $1::date <= (now() AT TIME ZONE $2)::date AS past',
      [expiresOn, timezone()],
    );
    if (rows[0].past) throw new BadRequestException("La date d'expiration est déjà passée.");

    const secret = input.secret || (await this.savedSecret(tenant, clientId));
    const { objectId, everywhere } = await requestToken({ tenant, clientId, secret }).catch(refuse);
    await this.db.query(
      `INSERT INTO microsoft
         (tenant, client_id, secret, expires_on, object_id, everywhere, saved_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (only_row) DO UPDATE SET
         -- Un nouveau secret ne change pas les boîtes ouvertes à cette inscription.
         tested_at = CASE WHEN microsoft.client_id = EXCLUDED.client_id THEN microsoft.tested_at END,
         tenant = EXCLUDED.tenant, client_id = EXCLUDED.client_id, secret = EXCLUDED.secret,
         expires_on = EXCLUDED.expires_on, object_id = EXCLUDED.object_id,
         everywhere = EXCLUDED.everywhere, saved_by = EXCLUDED.saved_by, saved_at = now()`,
      [tenant, clientId, this.box.seal(secret, OWNER), expiresOn, objectId, everywhere, savedBy],
    );
  }

  private async savedSecret(tenant: string, clientId: string): Promise<string> {
    const saved = await this.registration().catch(() => null);
    if (saved?.tenant !== tenant || saved.clientId !== clientId) {
      throw new BadRequestException('Collez la valeur du secret client.');
    }
    return saved.secret;
  }

  async remove(): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM microsoft');
    return Boolean(rowCount);
  }

  /** Un vrai email, pour vérifier que Microsoft laisse le service écrire depuis cette boîte. */
  async test(from: string, to: string) {
    // Un nouveau jeton : les droits ont peut-être changé depuis le précédent.
    this.held = undefined;
    const { savedAt, ...registration } = await this.registration().catch(refuse);
    const { objectId, everywhere } = await this.token(savedAt, registration).catch(refuse);
    await this.db.query('UPDATE microsoft SET object_id = $1, everywhere = $2', [
      objectId,
      everywhere,
    ]);
    const text = `Cet email est parti de ${from} par Microsoft 365. ${to} l'a demandé depuis le dashboard des notifications.`;
    await this.send(from, {
      to,
      from,
      subject: 'Essai de Microsoft 365',
      text,
      html: `<p>${escapeHtml(text)}</p>`,
      category: 'essai',
    }).catch(refuse);
    await this.db.query('UPDATE microsoft SET tested_at = now()');
  }

  /** Quand cet email peut partir, au rythme de sa boîte. null : tout de suite. */
  async turn(mailbox: string): Promise<Date | null> {
    const { rows } = await this.db.query<{ at: Date; later: boolean }>(
      `WITH turn AS (
         INSERT INTO mailboxes AS m (address, next_at) VALUES ($1, now() + make_interval(secs => $2))
         ON CONFLICT (address) DO UPDATE
           SET next_at = GREATEST(m.next_at, now()) + make_interval(secs => $2)
         RETURNING next_at - make_interval(secs => $2 * ${BURST}) AS at
       )
       SELECT at, at > now() AS later FROM turn`,
      [mailbox, this.step],
    );
    return rows[0].later ? rows[0].at : null;
  }

  /** Envoie depuis cette boîte, ou lève une MailError. */
  async send(mailbox: string, mail: Mail): Promise<void> {
    const { savedAt, ...registration } = await this.registration();
    const token = this.token(savedAt, registration);
    const { value } = await token;
    try {
      await sendByMicrosoft(value, mailbox, mail);
    } catch (e) {
      const { status, retryAfter } = e as MailError;
      if (retryAfter) await this.slowDown(mailbox, retryAfter);
      if (status !== 401) throw e;
      // Un jeton peut être révoqué avant l'heure. Un neuf dit si c'est la boîte qui est refusée.
      if (this.held?.token === token) this.held = undefined;
      const renewed = await this.token(savedAt, registration);
      await sendByMicrosoft(renewed.value, mailbox, mail);
    }
  }

  /** Microsoft impose une pause à cette boîte : les emails suivants l'attendent aussi. */
  private async slowDown(mailbox: string, seconds: number) {
    await this.db.query(
      `UPDATE mailboxes SET next_at =
         GREATEST(next_at, now() + make_interval(secs => LEAST($2::float8, 3600) + $3 * ${BURST}))
       WHERE address = $1`,
      [mailbox, seconds, this.step],
    );
  }

  /** L'inscription est relue à chaque envoi : un nouveau secret sert dès l'email suivant. */
  private async registration(): Promise<Registration & { savedAt: Date }> {
    const { rows } = await this.db.query<Omit<Registration, 'secret'> & { secret: Buffer; savedAt: Date }>(
      'SELECT tenant, client_id AS "clientId", secret, saved_at AS "savedAt" FROM microsoft',
    );
    if (!rows[0]) {
      throw new MailError("Microsoft 365 n'est pas relié au service", 'busy', { setting: 'key' });
    }
    try {
      return { ...rows[0], secret: this.box!.open(rows[0].secret, OWNER) };
    } catch {
      const message = 'Le secret de Microsoft 365 est illisible, car ENCRYPTION_KEY a changé';
      throw new MailError(message, 'busy', { setting: 'key' });
    }
  }

  /** Un jeton sert à tous les emails pendant une heure. Un refus est retenu quelques secondes. */
  private token(savedAt: Date, registration: Registration): Promise<Token> {
    const at = savedAt.getTime();
    if (this.held?.savedAt === at && Date.now() < this.held.until) return this.held.token;
    const held = { savedAt: at, until: Infinity, token: requestToken(registration) };
    this.held = held;
    held.token.then(
      ({ lifetime }) => (held.until = Date.now() + (lifetime - EARLY) * 1_000),
      () => (held.until = Date.now() + 5_000),
    );
    return held.token;
  }
}

/** Pour le dashboard : la cause, prête à afficher. */
function refuse(e: unknown): never {
  if (e instanceof MailError) throw new BadRequestException(`${e.message}.`);
  throw e;
}
