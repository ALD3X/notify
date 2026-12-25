import { createServer, type Server } from 'node:http';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Pool } from 'pg';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';
import { CHANNELS, type Channel, type Status } from './notify.service.js';
import { READY_SINCE } from './schedule.js';
import { STATS_DB } from './stats-db.js';

export interface Settled {
  app: string;
  channel: Channel;
  status: Status;
  /** Secondes depuis le moment où il pouvait partir. */
  waited: number;
}

/**
 * Les mesures pour Prometheus. Les compteurs sont ceux de ce serveur : Prometheus les additionne.
 * Ce qui attend et les alertes viennent de la base, donc identiques sur chacun.
 */
@Injectable()
export class MetricsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('metrics');
  private readonly registry = new Registry();
  private server?: Server;

  private readonly requested = this.counter('requested', "Messages demandés par les apps", ['app', 'channel']);
  private readonly done = this.counter('settled', "Messages dont le sort est connu", ['app', 'channel', 'status']);
  private readonly retries = this.counter('retries', "Essais ratés, qui seront refaits", ['channel']);
  private readonly delay = new Histogram({
    name: 'notify_delay_seconds',
    help: "Attente entre le moment où un message pouvait partir et son départ",
    labelNames: ['channel'],
    buckets: [0.5, 1, 2, 5, 10, 30, 60, 300, 900, 3600],
    registers: [this.registry],
  });
  private readonly waiting = this.gauge('waiting', 'Messages qui pourraient partir, et attendent', ['channel']);
  private readonly oldest = this.gauge('oldest_waiting_seconds', "Âge du plus ancien d'entre eux", ['channel']);
  private readonly paused = this.gauge('paused_apps', 'Apps dont les envois sont suspendus', []);
  private readonly alerts = this.gauge('open_alerts', 'Alertes ouvertes', ['level']);

  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  private counter<T extends string>(name: string, help: string, labelNames: T[]) {
    return new Counter({ name: `notify_${name}_total`, help, labelNames, registers: [this.registry] });
  }

  private gauge<T extends string>(name: string, help: string, labelNames: T[]) {
    return new Gauge({ name: `notify_${name}`, help, labelNames, registers: [this.registry] });
  }

  /** Sur son propre port, que rien n'expose : ces chiffres n'ont pas de mot de passe. */
  onApplicationBootstrap() {
    const port = Number(process.env.METRICS_PORT);
    if (!port) return;
    collectDefaultMetrics({ register: this.registry });
    this.server = createServer((req, res) => {
      if (req.url !== '/metrics') return res.writeHead(404).end();
      this.read().then(
        (text) => res.writeHead(200, { 'Content-Type': this.registry.contentType }).end(text),
        (e) => {
          this.log.error(e);
          res.writeHead(500).end();
        },
      );
    });
    // Un port déjà pris ne doit pas empêcher les envois.
    this.server.on('error', (e) => this.log.error(e));
    this.server.listen(port);
  }

  onApplicationShutdown() {
    this.server?.close();
  }

  accepted(app: string, channel: Channel, count: number) {
    this.requested.inc({ app, channel }, count);
  }

  settled({ app, channel, status, waited }: Settled) {
    this.done.inc({ app, channel, status });
    if (status === 'sent') this.delay.observe({ channel }, Math.max(0, waited));
  }

  retried(channel: Channel) {
    this.retries.inc({ channel });
  }

  async read(): Promise<string> {
    const [queue, others] = await Promise.all([
      this.db.query<{ channel: Channel; count: number; age: number }>(
        `SELECT n.channel, count(*)::int AS count,
           extract(epoch FROM now() - min(GREATEST(${READY_SINCE}, a.resumed_at)))::float8 AS age
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.status = 'queued' AND a.paused_at IS NULL AND (n.due_at IS NULL OR n.due_at <= now())
         GROUP BY n.channel`,
      ),
      this.db.query<{ paused: number; levels: Record<string, number> }>(
        `SELECT (SELECT count(*)::int FROM apps WHERE paused_at IS NOT NULL) AS paused,
           (SELECT jsonb_object_agg(l.level, (SELECT count(*) FROM alerts a
              WHERE a.resolved_at IS NULL AND a.level = l.level))
            FROM unnest(enum_range(NULL::alert_level)) AS l (level)) AS levels`,
      ),
    ]);
    for (const channel of CHANNELS) {
      const row = queue.rows.find((r) => r.channel === channel);
      this.waiting.set({ channel }, row?.count ?? 0);
      this.oldest.set({ channel }, row?.age ?? 0);
    }
    const [{ paused, levels }] = others.rows;
    this.paused.set(paused);
    for (const [level, count] of Object.entries(levels)) this.alerts.set({ level }, count);
    return this.registry.metrics();
  }
}
