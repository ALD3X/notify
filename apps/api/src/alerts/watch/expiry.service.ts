import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../../config.js';
import { STATS_DB } from '../../stats-db.js';
import type { Problem } from '../alert.js';

/** Les secrets qui vont expirer. */
@Injectable()
export class ExpiryChecks {
  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /** Le secret déposé a une date de fin, choisie chez Microsoft. Ensuite, plus rien ne part. */
  async microsoftKey(): Promise<Problem[]> {
    const end = await this.endingSoon('microsoft');
    if (!end) return [];
    const { days, date } = end;
    return [
      {
        app: null,
        key: 'microsoft-key',
        level: days > 7 ? 'warn' : 'error',
        title:
          days > 0
            ? 'Le secret de Microsoft 365 va bientôt expirer'
            : 'Le secret de Microsoft 365 a expiré',
        detail: `Date de fin : le ${date}. Créez un nouveau secret client chez Microsoft, puis déposez-le dans le dashboard, page Microsoft 365. Sans lui, les emails qui passent par Microsoft ne partiront plus.`,
      },
    ];
  }

  /** Même chose pour la connexion au dashboard : ensuite, plus personne n'entre avec ce compte. */
  async ssoKey(): Promise<Problem[]> {
    const end = await this.endingSoon("sso WHERE state = 'live'");
    if (!end) return [];
    const { days, date } = end;
    return [
      {
        app: null,
        key: 'sso-key',
        level: days > 7 ? 'warn' : 'error',
        title:
          days > 0
            ? "Le secret de la connexion d'entreprise va bientôt expirer"
            : "Le secret de la connexion d'entreprise a expiré",
        detail: `Date de fin : le ${date}. Créez un nouveau secret client chez le fournisseur, puis déposez-le dans le dashboard, « Administration », « Connexion ». Sans lui, plus personne n'entrera avec le compte de l'entreprise.`,
      },
    ];
  }

  /** Les jours qui restent à un secret, s'il y en a 30 au plus. */
  private async endingSoon(from: string) {
    const { rows } = await this.statsDb.query<{ days: number | null; date: string }>(
      `SELECT expires_on - (now() AT TIME ZONE $1)::date AS days,
         to_char(expires_on, 'DD/MM/YYYY') AS date
       FROM ${from}`,
      [timezone()],
    );
    const [end] = rows;
    if (!end || end.days === null || end.days > 30) return null;
    return { days: end.days, date: end.date };
  }
}
