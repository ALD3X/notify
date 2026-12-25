import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Right } from './access.js';
import { type Account, AuthService } from './auth.service.js';

export interface Session extends Account {
  token: string;
}

/** La personne qui appelle la route. */
export const Me = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Session => ctx.switchToHttp().getRequest().session,
);

/**
 * Le droit qu'exige une route. read, write et delete portent sur l'app de l'adresse (:id),
 * ou sur toutes les apps si l'adresse n'en contient pas. session : il suffit d'être connecté.
 */
export const Needs = Reflector.createDecorator<Right | 'admin' | 'session'>();

/** Une route ouverte avant d'avoir activé la double authentification imposée. */
export const Enrolling = Reflector.createDecorator<true>();

const REFUSALS: Record<Right, (app: string) => string> = {
  read: (app) => `Vous n'avez pas accès à l'app « ${app} ».`,
  write: (app) => `Vos droits sur l'app « ${app} » ne permettent pas de la modifier.`,
  delete: (app) => `Vos droits sur l'app « ${app} » ne permettent pas de supprimer.`,
};

export const refusal = (right: Right, app: string) =>
  new ForbiddenException(REFUSALS[right](app));

/** Identifie la personne et contrôle ses droits. Une route sans @Needs est fermée à tous. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    // Relus à chaque requête : un droit retiré cesse d'agir tout de suite.
    const account = await this.auth.accountOf(token);
    if (!account) throw new UnauthorizedException();
    req.session = { token, ...account } satisfies Session;

    if (account.mustEnroll && !this.reflector.get(Enrolling, ctx.getHandler())) {
      throw new ForbiddenException({
        message: "Activez d'abord la double authentification.",
        code: 'two-factor',
      });
    }

    const { access } = account;
    const need = this.reflector.getAllAndOverride(Needs, [ctx.getHandler(), ctx.getClass()]);
    if (need === 'session') return true;
    if (need === 'admin' || !need) {
      if (need && access.admin) return true;
      throw new ForbiddenException('Cette action est réservée aux administrateurs.');
    }
    const { id } = req.params;
    if (access.can(need, id)) return true;
    throw id
      ? refusal(access.can('read', id) ? need : 'read', id)
      : new ForbiddenException('Vos droits doivent porter sur toutes les apps.');
  }
}
