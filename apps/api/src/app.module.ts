import { BullModule } from '@nestjs/bullmq';
import { Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool, type PoolConfig } from 'pg';
import { adminProviders } from './admin/providers.js';
import { alertProviders } from './alerts/providers.js';
import { controllers } from './controllers.js';
import { sendingProviders } from './providers.js';
import { closeBackup } from './smtp.js';
import { STATS_DB } from './stats-db.js';

const defaultJobOptions = {
  // 5 s, 10 s, 20 s... soit environ 40 minutes d'essais si SendGrid ou Firebase tombe
  attempts: 10,
  backoff: { type: 'exponential', delay: 5_000 },
  // Postgres garde l'historique. Un message n'est dans Redis que s'il reste à envoyer.
  removeOnComplete: true,
  removeOnFail: true,
};

function createPool(config?: PoolConfig) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ...config });
  // Sans écouteur, une coupure de Postgres arrêterait le processus.
  pool.on('error', (e) => new Logger('postgres').error(e.message));
  return pool;
}

@Module({
  imports: [
    BullModule.forRoot({ connection: { url: process.env.REDIS_URL } }),
    BullModule.registerQueue(
      { name: 'email', defaultJobOptions },
      { name: 'push', defaultJobOptions },
      { name: 'inbox', defaultJobOptions },
    ),
  ],
  controllers,
  providers: [
    { provide: Pool, useFactory: () => createPool() },
    {
      provide: STATS_DB,
      useFactory: () => createPool({ max: 4, statement_timeout: 15_000 }),
    },
    ...sendingProviders,
    ...adminProviders,
    ...alertProviders,
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(
    private readonly db: Pool,
    @Inject(STATS_DB) private readonly statsDb: Pool,
  ) {}

  // Dernière étape de l'arrêt : les jobs en cours sont déjà terminés.
  async onApplicationShutdown() {
    closeBackup();
    await Promise.all([this.db.end(), this.statsDb.end()]);
  }
}
