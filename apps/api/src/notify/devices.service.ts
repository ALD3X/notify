import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from '../db.js';
import type { Device } from './notification.js';

/** Les appareils à joindre par push, et ce qui désigne une personne. */
@Injectable()
export class DevicesService {
  constructor(private readonly db: Pool) {}

  async addDevice(appId: string, userId: string, device: Device) {
    // Un téléphone qui change de compte est rattaché au nouvel utilisateur.
    await this.db.query(
      `INSERT INTO device_tokens (app_id, token, is_fid, user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (app_id, token) DO UPDATE
         SET user_id = EXCLUDED.user_id, is_fid = EXCLUDED.is_fid, updated_at = now()`,
      [appId, device.id, device.isFid, userId],
    );
  }

  async removeDevices(appId: string, ids: string[]) {
    await this.db.query(
      'DELETE FROM device_tokens WHERE app_id = $1 AND token = ANY($2)',
      [appId, ids],
    );
  }

  async devicesOf(appId: string, userId: string): Promise<Device[]> {
    const { rows } = await this.db.query<Device>(
      `SELECT token AS id, is_fid AS "isFid" FROM device_tokens
       WHERE app_id = $1 AND user_id = $2`,
      [appId, userId],
    );
    return rows;
  }

  /**
   * Efface tout ce qui désigne un utilisateur. Les envois restent dans les statistiques,
   * sous un nom qui ne mène plus à personne.
   */
  async forgetUser(appId: string, userId: string) {
    await transaction(this.db, async (tx) => {
      for (const table of ['device_tokens', 'opt_outs']) {
        await tx.query(`DELETE FROM ${table} WHERE app_id = $1 AND user_id = $2`, [appId, userId]);
      }
      await tx.query(
        `DELETE FROM notification_files WHERE notification_id IN (
           SELECT id FROM notifications WHERE app_id = $1 AND user_id = $2)`,
        [appId, userId],
      );
      await tx.query(
        `UPDATE notifications SET user_id = $3, recipient = NULL, sender = NULL, title = '',
           body = '', button = NULL, link = NULL, data = '{}', idempotency_key = 'effacé:' || id,
           error = CASE WHEN status = 'queued' THEN 'Utilisateur effacé avant l''envoi' ELSE error END,
           status = CASE WHEN status = 'queued' THEN 'canceled' ELSE status END
         WHERE app_id = $1 AND user_id = $2`,
        [appId, userId, `effacé-${randomUUID().slice(0, 8)}`],
      );
    });
  }
}
