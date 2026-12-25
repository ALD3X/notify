import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from '../db.js';
import { type Member, regroup } from '../group.js';
import type { NotificationRow } from './notification.js';

@Injectable()
export class GatherService {
  constructor(private readonly db: Pool) {}

  /**
   * Réunit les messages qui attendaient avec celui-ci. Le résultat est écrit dans sa ligne : un
   * nouvel essai, ou un renvoi, repart avec le même contenu. null si un autre l'a déjà réuni.
   */
  async gather(n: NotificationRow): Promise<NotificationRow | null> {
    if (!n.groupable || n.group_count !== null || !n.group_title) return n;
    const same = [n.app_id, n.user_id, n.event, n.channel, n.recipient, n.sender];
    return transaction(this.db, async (tx) => {
      // Deux messages du même groupe peuvent être traités au même instant.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify(same)]);
      const { rows } = await tx.query<Member>(
        `SELECT id, title, body, link, data FROM notifications
         WHERE app_id = $1 AND user_id = $2 AND event = $3 AND channel = $4
           AND recipient IS NOT DISTINCT FROM $5 AND sender IS NOT DISTINCT FROM $6
           AND status = 'queued' AND groupable AND group_count IS NULL
           AND (due_at <= now() + interval '1 second' OR id = $7)
         ORDER BY created_at, id FOR UPDATE`,
        [...same, n.id],
      );
      if (!rows.some(({ id }) => id === n.id)) return null;
      const content =
        rows.length > 1
          ? regroup(n.channel, n.group_title!, rows)
          : { title: n.title, body: n.body, format: n.format, button: n.button, link: n.link };
      await tx.query(
        `UPDATE notifications SET title = $2, body = $3, format = $4, button = $5, link = $6,
           group_count = $7 WHERE id = $1`,
        [n.id, content.title, content.body, content.format, content.button, content.link, rows.length],
      );
      const others = rows.filter(({ id }) => id !== n.id).map(({ id }) => id);
      await tx.query(
        "UPDATE notifications SET status = 'grouped', group_id = $2, error = NULL WHERE id = ANY($1)",
        [others, n.id],
      );
      return { ...n, ...content, group_count: rows.length };
    });
  }
}
