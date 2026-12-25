import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { SecretBox } from '../secret-box.js';
import { toSlack, toTeams, toWebhook } from './compose-chat.js';
import type { Notice } from './describe.js';
import { NEEDS_ENCRYPTION_KEY } from './web-push/keys.service.js';

export const CHANNEL_KINDS = ['teams', 'slack', 'webhook'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  host: string;
  /** Le dernier message : quand, et l'erreur s'il n'est pas parti. */
  lastAt: Date | null;
  lastError: string | null;
}

const FORMATS = { teams: toTeams, slack: toSlack, webhook: toWebhook };

/** Les salons Teams et Slack, et les autres services prévenus par une adresse web. */
@Injectable()
export class ChannelsService {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  async list(): Promise<Channel[]> {
    const { rows } = await this.db.query<Channel>(
      `SELECT c.id, c.name, c.kind, c.host, d.at AS "lastAt", d.error AS "lastError"
       FROM alert_channels c
       LEFT JOIN LATERAL (
         SELECT COALESCE(sent_at, created_at) AS at, error FROM alert_deliveries
         WHERE via = 'channel' AND target = c.id::text AND (sent_at IS NOT NULL OR attempts > 0)
         ORDER BY id DESC LIMIT 1
       ) d ON true
       ORDER BY lower(c.name)`,
    );
    return rows;
  }

  async create(name: string, kind: ChannelKind, url: string) {
    if (!this.box) throw new BadRequestException(NEEDS_ENCRYPTION_KEY);
    const id = randomUUID();
    await this.db.query(
      'INSERT INTO alert_channels (id, name, kind, url, host) VALUES ($1, $2, $3, $4, $5)',
      [id, name, kind, this.box.seal(url, id), new URL(url).host],
    );
    return { id };
  }

  /** Renvoie son nom, s'il existait encore. */
  async remove(id: string): Promise<string | undefined> {
    const { rows } = await this.db.query<{ name: string }>(
      'DELETE FROM alert_channels WHERE id = $1 RETURNING name',
      [id],
    );
    return rows[0]?.name;
  }

  async send(id: string, notices: Notice[], dashboardUrl: string | null) {
    const { rows } = await this.db.query<{ kind: ChannelKind; url: Buffer }>(
      'SELECT kind, url FROM alert_channels WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw new NotFoundException("Ce salon n'existe plus.");
    const [{ kind, url }] = rows;
    let address: string;
    try {
      address = this.box!.open(url, id);
    } catch {
      throw new Error("ENCRYPTION_KEY manque ou a changé : ajoutez ce salon de nouveau");
    }
    const { host } = new URL(address);
    const res = await fetch(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(FORMATS[kind](notices, dashboardUrl)),
      redirect: 'manual', // une adresse qui a changé doit se voir
      signal: AbortSignal.timeout(10_000),
    }).catch((e) => {
      throw new Error(`${host} est injoignable (${e.cause?.code ?? e.name})`);
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      throw new Error(`${host} a répondu ${res.status} ${detail}`.trim());
    }
  }
}
