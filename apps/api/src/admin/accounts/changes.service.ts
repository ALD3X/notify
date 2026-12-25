import { ConflictException, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { LOCKS, transaction } from '../../db.js';

/** Tout changement de droits, un à la fois : il reste toujours un administrateur. */
@Injectable()
export class AccessChanges {
  constructor(private readonly db: Pool) {}

  /**
   * Les changements d'accès se font un par un, et jamais au prix de l'accès de leur
   * auteur. Il reste ainsi toujours un administrateur, même si deux d'entre eux se
   * retirent l'un l'autre au même instant.
   */
  async change<T>(author: string, work: (tx: PoolClient) => Promise<T>): Promise<T> {
    try {
      return await transaction(this.db, async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
        const result = await work(tx);
        const { rowCount } = await tx.query(
          `SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
           WHERE ur.email = $1 AND r.admin`,
          [author],
        );
        if (!rowCount) {
          throw new ConflictException(
            'Vous ne seriez plus administrateur. Demandez ce changement à un autre administrateur.',
          );
        }
        return result;
      });
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'roles_name') {
        throw new ConflictException('Un autre rôle porte déjà ce nom.');
      }
      throw e;
    }
  }
}
