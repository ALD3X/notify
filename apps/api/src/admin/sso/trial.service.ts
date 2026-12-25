import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../../alerts/alerts.service.js';
import { LOCKS, transaction } from '../../db.js';
import type { Session } from '../session.js';
import { companyEmail, subjectOf } from './claims.js';
import { SsoClient } from './client.service.js';
import { SsoLinks } from './links.service.js';
import { depart, discover, reason } from './oidc.js';
import { type Flow, type Provider, type Refusal, refuse, type State } from './sso.js';

/** L'essai qui fait passer les réglages déposés en service. */
@Injectable()
export class SsoTrial {
  private readonly log = new Logger('sso');

  constructor(
    private readonly db: Pool,
    private readonly alerts: AlertsService,
    private readonly links: SsoLinks,
    private readonly client: SsoClient,
  ) {}

  /** Les erreurs d'un essai restent à l'écran : elles ne concernent personne d'autre. */
  private async trial(provider: Provider) {
    try {
      return await discover(provider.issuer, provider.clientId, this.links.open(provider));
    } catch (e) {
      const message = `Le fournisseur est injoignable ou mal réglé : ${reason(e as Error)}`;
      this.log.warn(message);
      throw new HttpException({ message, code: 'down' satisfies Refusal }, 409);
    }
  }

  async startTrial(redirectUri: string) {
    return depart(await this.trial(await this.client.candidate()), redirectUri);
  }

  /**
   * L'administrateur revient du fournisseur : la connexion marche, elle s'ouvre donc à tous. mine :
   * il est entré avec son propre compte.
   */
  async finishTrial(callback: string, flow: Flow, me: Session): Promise<{ mine: boolean }> {
    const provider = await this.client.candidate();
    const claims = await this.client.exchange(await this.trial(provider), callback, flow, async (e) => {
      this.log.warn(`Essai refusé : ${reason(e)}`);
      return refuse('secret');
    });
    const email = companyEmail(claims);
    if (!email) throw refuse('outside');
    const subject = subjectOf(claims);

    const mine = await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      const { rows } = await tx.query<Provider & { state: State; required: boolean }>(
        'SELECT state, issuer, client_id AS "clientId", secret AS sealed, required FROM sso FOR UPDATE',
      );
      const tested = rows.find((row) => row.sealed.equals(provider.sealed));
      if (!tested) throw refuse('failed'); // d'autres réglages ont été déposés entre-temps
      const live = rows.find(({ state }) => state === 'live');

      // Un autre fournisseur, ou une autre inscription, donne d'autres identifiants aux mêmes
      // personnes. Chacune sera reconnue à son adresse, comme à sa première connexion.
      if (live?.issuer !== tested.issuer || live.clientId !== tested.clientId) {
        await tx.query('UPDATE users SET sso_subject = NULL WHERE sso_subject IS NOT NULL');
      }
      if (email === me.email) {
        await tx.query(
          `UPDATE users SET sso_subject = $2 WHERE email = $1 AND sso_subject IS NULL
             AND NOT EXISTS (SELECT FROM users WHERE sso_subject = $2)`,
          [me.email, subject],
        );
      }
      const { rowCount } = await tx.query('SELECT FROM users WHERE email = $1 AND sso_subject = $2', [
        me.email,
        subject,
      ]);
      // Sans mot de passe pour rattraper une erreur, il doit être sûr de pouvoir revenir.
      if (live?.required && !rowCount) throw refuse('other');

      if (tested.state === 'draft') await tx.query("DELETE FROM sso WHERE state = 'live'");
      await tx.query("UPDATE sso SET state = 'live', tested_at = now(), required = $2 WHERE state = $1", [
        tested.state,
        live?.required ?? false,
      ]);
      return Boolean(rowCount);
    });
    await this.alerts.fixed(null, ['sso', 'sso-key'], me.email);
    return { mine };
  }
}
