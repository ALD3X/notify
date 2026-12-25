import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';

export const BURST = 4; // le nombre d'envois que Microsoft accepte en même temps pour une boîte

/** Microsoft limite le rythme de chaque boîte : chacune sert un email à la fois. */
@Injectable()
export class MailboxTurns {
  /**
   * Secondes entre deux emails d'une même boîte, une fois les premiers partis à la suite. Une
   * minute n'en compte ainsi jamais plus de 30, la limite de Microsoft.
   */
  step = 60 / (30 - BURST);

  constructor(private readonly db: Pool) {}

  /** Quand cet email peut partir, au rythme de sa boîte. null : tout de suite. */
  async turn(mailbox: string): Promise<Date | null> {
    const { rows } = await this.db.query<{ at: Date; later: boolean }>(
      `WITH turn AS (
         INSERT INTO mailboxes AS m (address, next_at) VALUES ($1, now() + make_interval(secs => $2))
         ON CONFLICT (address) DO UPDATE
           SET next_at = GREATEST(m.next_at, now()) + make_interval(secs => $2)
         RETURNING next_at - make_interval(secs => $2 * ${BURST}) AS at
       )
       SELECT at, at > now() AS later FROM turn`,
      [mailbox, this.step],
    );
    return rows[0].later ? rows[0].at : null;
  }

  /** Microsoft impose une pause à cette boîte : les emails suivants l'attendent aussi. */
  async slowDown(mailbox: string, seconds: number) {
    await this.db.query(
      `UPDATE mailboxes SET next_at =
         GREATEST(next_at, now() + make_interval(secs => LEAST($2::float8, 3600) + $3 * ${BURST}))
       WHERE address = $1`,
      [mailbox, seconds, this.step],
    );
  }
}
