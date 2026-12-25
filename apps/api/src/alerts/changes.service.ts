import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { Access } from '../admin/access.js';
import type { Alert } from './alert.js';
import { AlertDispatcher } from './dispatcher.service.js';
import { AlertReader } from './reader.service.js';

@Injectable()
export class AlertChanges {
  constructor(
    private readonly db: Pool,
    private readonly dispatcher: AlertDispatcher,
    private readonly reader: AlertReader,
  ) {}

  /** Quelqu'un s'en occupe : les relances et les règles qui patientaient s'arrêtent. */
  async acknowledge(access: Access, id: string, email: string): Promise<Alert> {
    const alert = await this.reader.changeable(access, id);
    await this.db.query(
      `UPDATE alerts SET acknowledged_at = now(), acknowledged_by = $2
       WHERE id = $1 AND acknowledged_at IS NULL AND resolved_at IS NULL`,
      [id, email],
    );
    return alert;
  }

  async resolve(access: Access, id: string, email: string): Promise<Alert> {
    const alert = await this.reader.changeable(access, id);
    await this.db.query(
      `UPDATE alerts SET resolved_at = now(), resolved_by = $2
       WHERE id = $1 AND resolved_at IS NULL`,
      [id, email],
    );
    this.dispatcher.wake();
    return alert;
  }
}
