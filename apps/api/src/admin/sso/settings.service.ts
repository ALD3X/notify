import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../../config.js';
import { SecretBox } from '../../secret-box.js';
import { readIssuer } from './claims.js';
import { SsoLinks } from './links.service.js';
import { checkSecret, discover, reason } from './oidc.js';
import { NAMES, OWNER, type SsoInput } from './sso.js';

/** Ce qu'un administrateur change dans l'assistant. */
@Injectable()
export class SsoSettings {
  private readonly box = SecretBox.fromEnv();

  constructor(
    private readonly db: Pool,
    private readonly links: SsoLinks,
  ) {}

  /**
   * Vérifie les réglages chez le fournisseur, puis les garde. Rien ne change pour personne avant un
   * essai réussi : une erreur ici ne doit fermer la porte à personne. Renvoie vrai si c'est inutile,
   * car seuls le nom ou la date ont changé.
   */
  async save(input: SsoInput, savedBy: string): Promise<boolean> {
    if (!this.box) {
      throw new BadRequestException(
        "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.",
      );
    }
    const issuer = readIssuer(input.issuer);
    const { clientId, expiresOn = null } = input;
    const name = NAMES[new URL(issuer).hostname] ?? (input.name?.trim() || 'votre compte');
    const { rows } = await this.db.query<{ past: boolean | null }>(
      'SELECT $1::date <= (now() AT TIME ZONE $2)::date AS past',
      [expiresOn, timezone()],
    );
    if (rows[0].past) throw new BadRequestException("La date d'expiration est déjà passée.");

    const kept = input.secret ? null : await this.links.savedSecret(issuer, clientId);
    const secret = input.secret || kept!.secret;
    const config = await discover(issuer, clientId, secret).catch((e: Error) => {
      throw new BadRequestException(
        `Ce fournisseur est injoignable, ou son adresse est fausse : ${reason(e)}`,
      );
    });
    await checkSecret(config);

    // Ni le compte ni le secret ne changent : il n'y a rien à essayer de nouveau.
    if (kept?.state === 'live') {
      await this.db.query("UPDATE sso SET name = $1, expires_on = $2 WHERE state = 'live'", [
        name,
        expiresOn,
      ]);
      await this.discard();
      return true;
    }
    await this.db.query(
      `INSERT INTO sso (state, issuer, client_id, secret, name, expires_on, saved_by)
       VALUES ('draft', $1, $2, $3, $4, $5, $6)
       ON CONFLICT (state) DO UPDATE SET
         issuer = EXCLUDED.issuer, client_id = EXCLUDED.client_id, secret = EXCLUDED.secret,
         name = EXCLUDED.name, expires_on = EXCLUDED.expires_on, saved_by = EXCLUDED.saved_by,
         saved_at = now()`,
      [issuer, clientId, this.box.seal(secret, OWNER), name, expiresOn, savedBy],
    );
    return false;
  }

  /** Oublie les réglages qui attendent un essai. */
  async discard(): Promise<boolean> {
    const { rowCount } = await this.db.query("DELETE FROM sso WHERE state = 'draft'");
    return Boolean(rowCount);
  }
}
