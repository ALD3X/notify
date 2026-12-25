import { rekey } from './rekey.js';
import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from './alerts/alerts.service.js';
import { alone, LOCKS } from './db.js';

@Injectable()
export class RekeyService {
  private readonly log = new Logger('maintenance');

  constructor(
    private readonly db: Pool,
    private readonly alerts: AlertsService,
  ) {}

  /** Une nouvelle clé de chiffrement : tout ce que l'ancienne protégeait passe à celle-ci. */
  async rekey() {
    await alone(this.db, LOCKS.rekey, async () => {
      const { changed, lost } = await rekey(this.db);
      if (lost.length) {
        await this.alerts.found({
          app: null,
          key: 'rekey',
          level: 'error',
          title: 'Des secrets sont illisibles avec les deux clés de chiffrement',
          detail: `À déposer de nouveau dans le dashboard : ${lost.join(', ')}. Vérifiez aussi ENCRYPTION_KEY_OLD.`,
        });
      } else if (changed) {
        await this.alerts.found({
          app: null,
          key: 'rekey',
          level: 'log',
          title: 'Les secrets utilisent la nouvelle clé de chiffrement',
          detail: `${changed} rechiffrés. Retirez ENCRYPTION_KEY_OLD des variables de l'API, puis détruisez l'ancienne clé.`,
        });
      }
      this.log.log(`Secrets rechiffrés : ${changed}${lost.length ? `, illisibles : ${lost.join(', ')}` : ''}`);
    });
  }
}
