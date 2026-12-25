import { ConflictException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import type { Session } from '../session.js';
import { SsoLinks } from './links.service.js';

/** Ce compte remplace-t-il les mots de passe ? Personne ne doit se retrouver dehors. */
@Injectable()
export class SsoAccess {
  constructor(
    private readonly db: Pool,
    private readonly links: SsoLinks,
  ) {}

  /** Impose le compte de l'entreprise, ou accepte de nouveau les mots de passe. */
  async require(required: boolean, me: Session) {
    // Dans une seule requête : ce compte peut être remplacé au même moment.
    const { rowCount } = await this.db.query(
      `UPDATE sso SET required = $1 WHERE state = 'live'
         AND (NOT $1 OR EXISTS (SELECT FROM users WHERE email = $2 AND sso_subject IS NOT NULL))`,
      [required, me.email],
    );
    if (!rowCount) {
      throw new ConflictException(
        "Connectez-vous d'abord vous-même avec ce compte : sinon, vous pourriez ne plus pouvoir entrer.",
      );
    }
  }

  /** Les mots de passe marchent de nouveau. Celui qui retire ce compte doit donc en avoir un. */
  async remove(me: Session): Promise<boolean> {
    if (!me.password && (await this.links.links()).live) {
      throw new ConflictException(
        "Vous n'avez pas de mot de passe : sans ce compte, vous ne pourriez plus entrer. Demandez à un administrateur qui en a un.",
      );
    }
    const { rowCount } = await this.db.query('DELETE FROM sso');
    return Boolean(rowCount);
  }
}
