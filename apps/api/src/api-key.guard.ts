import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { hashKey } from './api-key.js';

/** La clé d'API identifie l'app : une app ne peut pas envoyer au nom d'une autre. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly db: Pool) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const appId = await this.appOf(req.headers['x-api-key']);
    if (!appId) throw new UnauthorizedException();
    req.appId = appId;
    return true;
  }

  /** L'app à qui est cette clé, ou null. */
  async appOf(key: unknown): Promise<string | null> {
    if (typeof key !== 'string') return null;
    // Le dernier appel est noté une fois par minute au plus, pour ne pas écrire
    // dans la base à chaque requête.
    const { rows } = await this.db.query<{ app_id: string }>(
      `WITH used AS (
         UPDATE api_keys SET last_used_at = now()
         WHERE key_hash = $1
           AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')
       )
       SELECT app_id FROM api_keys WHERE key_hash = $1`,
      [hashKey(key)],
    );
    return rows[0]?.app_id ?? null;
  }
}
