import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { FirebaseLinks } from '../firebase/links.service.js';
import { SharedResults } from '../shared-results.js';
import { STATS_DB } from '../stats-db.js';
import { TrackingService } from '../tracking.service.js';
import { LogService } from './log.service.js';
import { type PeriodQuery, resolvePeriod } from './period.js';
import { StatsBreakdown } from './stats/breakdown.service.js';
import { StatsCurrent } from './stats/current.service.js';
import { StatsRhythm } from './stats/rhythm.service.js';
import { StatsTotals } from './stats/totals.service.js';

@Injectable()
export class StatsService {
  private readonly measured = new SharedResults<Awaited<ReturnType<StatsService['measure']>>>();

  constructor(
    @Inject(STATS_DB) private readonly db: Pool,
    private readonly links: FirebaseLinks,
    private readonly tracking: TrackingService,
    private readonly log: LogService,
    private readonly current: StatsCurrent,
    private readonly breakdown: StatsBreakdown,
    private readonly sums: StatsTotals,
    private readonly rhythm: StatsRhythm,
  ) {}

  /** Tout ce qu'affiche une page de KPI, pour ces apps, ou pour toutes si apps est null. */
  async get(query: PeriodQuery, apps: string[] | null) {
    const key = JSON.stringify([query.period, query.from, query.to, apps]);
    const [{ totals, series, ...measured }, queue, devices, recent] = await Promise.all([
      this.measured.get(key, () => this.measure(query, apps)),
      this.current.queue(apps),
      this.current.devices(apps),
      this.log.list({ ...query, limit: 10 }, apps),
    ]);

    const of = (id: string | null, current: boolean) =>
      totals.find((t) => t.app === id && t.current === current) ?? null;
    const perApp = Map.groupBy(series, (point) => point.app);
    const projects = await this.links.projects([...perApp.keys()]);
    return {
      ...measured,
      timezone: timezone(),
      tracking: this.tracking.enabled || (of(null, true)?.delivered ?? 0) > 0,
      totals: of(null, true),
      previous: of(null, false),
      apps: [...perApp].map(([id, points]) => ({
        id,
        firebaseProject: projects.get(id) ?? null,
        totals: of(id, true),
        previous: of(id, false),
        series: points.map(({ app: _, ...point }) => point),
      })),
      queue,
      devices,
      recent: recent.rows,
    };
  }

  /** Ce qui relit tous les envois de la période : plusieurs secondes s'il y en a un million. */
  private async measure(query: PeriodQuery, apps: string[] | null) {
    const at = new Date();
    const period = await resolvePeriod(this.db, query);
    const [totals, series, events, hours, delays, causes, users] = await Promise.all([
      this.sums.totals(period, apps),
      this.sums.series(period, apps),
      this.breakdown.events(period, apps),
      this.rhythm.hours(period, apps),
      this.rhythm.delays(period, apps),
      this.breakdown.causes(period, apps),
      this.breakdown.topUsers(period, apps),
    ]);
    return { at, period, totals, series, events, hours, delays, causes, users };
  }
}
