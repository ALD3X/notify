import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { formatSender, parseSender } from '../sender.js';

export interface AlertSettings {
  senderName: string;
  senderEmail: string;
  dashboardUrl: string;
}

/** L'expéditeur des alertes, et l'adresse où mènent leurs liens. */
@Injectable()
export class SettingsService {
  constructor(private readonly db: Pool) {}

  async read(): Promise<{ from: string | null; dashboardUrl: string | null }> {
    const { rows } = await this.db.query<{ from: string | null; dashboardUrl: string | null }>(
      'SELECT email_from AS "from", dashboard_url AS "dashboardUrl" FROM settings',
    );
    return rows[0];
  }

  async get(): Promise<AlertSettings> {
    const { from, dashboardUrl } = await this.read();
    const sender = from ? parseSender(from) : undefined;
    return {
      senderName: sender?.name ?? '',
      senderEmail: sender?.email ?? '',
      dashboardUrl: dashboardUrl ?? '',
    };
  }

  /** Sans adresse d'expéditeur, aucune alerte ne part par email. */
  async save({ senderName, senderEmail, dashboardUrl }: AlertSettings) {
    await this.db.query('UPDATE settings SET email_from = $1, dashboard_url = $2', [
      senderEmail ? formatSender(senderName, senderEmail) : null,
      dashboardUrl ? dashboardUrl.replace(/\/+$/, '') : null,
    ]);
  }
}
