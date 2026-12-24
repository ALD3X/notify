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
    const key = req.headers['x-api-key'];
    if (typeof key !== 'string') throw new UnauthorizedException();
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
    if (!rows[0]) throw new UnauthorizedException();
    req.appId = rows[0].app_id;
    return true;
  }
}
