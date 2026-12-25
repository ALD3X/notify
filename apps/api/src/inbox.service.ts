import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';

export interface InboxItem {
  id: string;
  event: string;
  title: string;
  body: string;
  link: string | null;
  at: Date;
  read: boolean;
}

const PAGE = 20;
const MANY = 100; // au-delà, une cloche affiche « 99+ »

/** SQL : ce que voit $2, utilisateur de l'app $1. Un contenu effacé ou périmé n'y est plus. */
const VISIBLE = `n.app_id = $1 AND n.user_id = $2 AND n.channel = 'inbox' AND n.status = 'sent'
  AND n.body <> '' AND (n.expires_at IS NULL OR n.expires_at > now())`;

/** La cloche : les messages affichés dans l'app elle-même. */
@Injectable()
export class InboxService {
  constructor(private readonly db: Pool) {}

  /** before : le dernier message de la page précédente. */
  async list(app: string, userId: string, before?: string) {
    const [items, unread] = await Promise.all([
      this.db.query<InboxItem>(
        `SELECT n.id, n.event, n.title, n.body, n.link, n.sent_at AS at,
           n.read_at IS NOT NULL AS read
         FROM notifications n WHERE ${VISIBLE}
           AND ($3::uuid IS NULL OR (n.sent_at, n.id) <
             (SELECT b.sent_at, b.id FROM notifications b WHERE b.id = $3 AND b.app_id = $1))
         ORDER BY n.sent_at DESC, n.id DESC LIMIT ${PAGE + 1}`,
        [app, userId, before ?? null],
      ),
      this.db.query<{ count: number }>(
        `SELECT count(*)::int FROM (
           SELECT FROM notifications n WHERE ${VISIBLE} AND n.read_at IS NULL LIMIT ${MANY}
         ) AS new`,
        [app, userId],
      ),
    ]);
    const page = items.rows.slice(0, PAGE);
    return {
      unread: unread.rows[0].count,
      items: page,
      next: items.rows.length > PAGE ? page.at(-1)!.id : null,
    };
  }

  /** Sans ids, tout est lu. */
  async markRead(app: string, userId: string, ids?: string[]) {
    await this.db.query(
      `UPDATE notifications n SET read_at = now()
       WHERE ${VISIBLE} AND n.read_at IS NULL AND ($3::uuid[] IS NULL OR n.id = ANY($3))`,
      [app, userId, ids ?? null],
    );
  }
}
