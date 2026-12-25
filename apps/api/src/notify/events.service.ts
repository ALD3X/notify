import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { COUNT } from '../group.js';
import { variables } from '../render.js';
import type { Channel } from './notification.js';

@Injectable()
export class EventsService {
  constructor(private readonly db: Pool) {}

  /** Les messages écrits pour l'app, et les variables qu'ils attendent. */
  async events(appId: string) {
    const { rows } = await this.db.query<{ event: string; channels: Channel[]; text: string; groupTitle: string | null }>(
      `SELECT t.event, array_agg(t.channel ORDER BY t.channel) AS channels,
         concat_ws(' ', string_agg(concat_ws(' ', t.title, t.body, t.button), ' ' ORDER BY t.channel),
           m.link) AS text, m.group_title AS "groupTitle"
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1 GROUP BY t.event, m.link, m.group_title ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ event, channels, text, groupTitle }) => {
      // Le service compte lui-même les messages qu'il réunit.
      const own = variables(groupTitle ?? '').filter((name) => name !== COUNT);
      return { event, channels, variables: [...new Set([...variables(text), ...own])] };
    });
  }
}
