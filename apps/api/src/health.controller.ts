import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Pool) {}

  /** Le processus répond. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /**
   * Prêt à recevoir du trafic. Redis n'est pas testé exprès : s'il tombe,
   * les notifications sont quand même acceptées et partiront à son retour.
   */
  @Get('ready')
  async ready() {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('Postgres injoignable');
    }
  }
}
