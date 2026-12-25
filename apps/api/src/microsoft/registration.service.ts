import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { refuse } from './refuse.js';
import { timezone } from '../config.js';
import { MailError } from '../mail-error.js';
import { SecretBox } from '../secret-box.js';
import type { MicrosoftLink, RegistrationInput } from './link.js';
import { type Registration, requestToken } from './token.js';

export const OWNER = 'microsoft 365'; // une app ne peut pas porter ce nom : il contient une espace

/** L'inscription du service chez Microsoft, avec son secret chiffré. */
@Injectable()
export class MicrosoftRegistration {
  private readonly box = SecretBox.fromEnv();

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

  /** L'inscription est relue à chaque envoi : un nouveau secret sert dès l'email suivant. */
  async registration(): Promise<Registration & { savedAt: Date }> {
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
}
