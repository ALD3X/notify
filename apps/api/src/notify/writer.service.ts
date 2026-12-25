import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from '../db.js';
import { readFiles, saveFiles } from '../files.js';
import type { Accepted, Recipient } from './accepted.js';
import { INSERT, type Inserted, insertValues, SLICE } from './insert.js';
import type { Planned } from './plan.js';
import { QueueService, type Waiting } from './queue.service.js';

/** Une demande, pour toutes ses personnes et tous ses canaux. */
export interface NotifyRequest {
  appId: string;
  event: string;
  /** Durée d'intérêt, en secondes. */
  ttl: number | null;
  sendAt: Date | null;
  /** La boîte Microsoft 365 que l'app a choisie. */
  sender: string | null;
  files: ReturnType<typeof readFiles>;
  /** « canal personne » pour chaque refus. */
  refusals: Set<string>;
}

const COUNTED = 2_000; // au-delà, une app est de toute façon en queue de file

type Reached = Recipient & { index: number };

/** Enregistre les messages d'un canal, puis les met en file. */
@Injectable()
export class MessageWriter {
  constructor(
    private readonly db: Pool,
    private readonly queues: QueueService,
  ) {}

  /** results : ce que l'app recevra, par personne. */
  async write(request: NotifyRequest, t: Planned, reached: Reached[], results: Accepted[][]) {
    let rank = await this.waiting(request.appId, t);
    // Par paquets : mille emails en HTML ne tiendraient pas dans une seule requête.
    for (let i = 0; i < reached.length; i += SLICE) {
      const slice = reached.slice(i, i + SLICE);
      const byKey = new Map((await this.insert(request, t, slice)).map((row) => [row.key, row]));
      const queued: Waiting[] = [];
      for (const { key, index } of slice) {
        const { id, status, dueAt, planned } = byKey.get(key)!;
        if (status === 'queued') queued.push({ id, rank: rank++, dueAt });
        results[index].push({
          channel: t.channel,
          id,
          status,
          ...(status === 'queued' && planned && { dueAt }),
        });
      }
      if (queued.length && !t.paused) await this.queues.enqueue(t.channel, queued);
    }
  }

  /** Combien de messages passeront avant ceux-ci. */
  private async waiting(appId: string, t: Planned): Promise<number> {
    // La cloche n'attend rien, mais son rang ne coûte presque rien à lire.
    const { rows } = await this.db.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM (
         SELECT FROM notifications q
         WHERE q.app_id = $1 AND q.channel = $2 AND q.status = 'queued'
           AND (q.due_at IS NULL OR q.due_at <= $3) LIMIT ${COUNTED}
       ) AS w`,
      [appId, t.channel, t.dueAt],
    );
    return rows[0].waiting;
  }

  private async insert(request: NotifyRequest, t: Planned, slice: Reached[]): Promise<Inserted[]> {
    const { appId, files } = request;
    const values = insertValues(request, t, slice);
    if (t.channel !== 'email' || !files.length) {
      return (await this.db.query<Inserted>(INSERT, values)).rows;
    }
    return transaction(this.db, async (tx) => {
      const { rows } = await tx.query<Inserted>(INSERT, values);
      const fresh = rows.filter((row) => row.fresh).map(({ id }) => id);
      if (fresh.length) await saveFiles(tx, appId, fresh, files);
      return rows;
    });
  }
}
