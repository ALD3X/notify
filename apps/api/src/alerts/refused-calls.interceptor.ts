import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { tap } from 'rxjs';
import { AlertsService } from './alerts.service.js';

/**
 * Une demande d'envoi refusée est une erreur dans l'app, qui n'en regarde pas toujours la
 * réponse. Sans alerte, personne ne saurait que ce message n'est pas parti.
 */
@Injectable()
export class RefusedCalls implements NestInterceptor {
  constructor(private readonly alerts: AlertsService) {}

  intercept(ctx: ExecutionContext, next: CallHandler) {
    const { appId } = ctx.switchToHttp().getRequest<{ appId: string }>();
    return next.handle().pipe(tap({ error: (e) => this.report(appId, e) }));
  }

  private async report(app: string, e: unknown) {
    if (!(e instanceof HttpException)) return; // une panne du service, pas une erreur de l'app
    const { message } = e.getResponse() as { message?: string | string[] };
    const answer = [message ?? e.message].flat().join(', ').slice(0, 300);
    if (e.getStatus() === 422) {
      return this.alerts.found({
        app,
        key: 'unknown-event',
        level: 'error',
        title: answer,
        detail:
          "L'app l'a demandé, et rien n'est parti. Écrivez ce message, ou corrigez le nom de l'événement dans l'app.",
      });
    }
    if (e.getStatus() === 403) {
      // La réponse donne l'adresse, l'alerte non : c'est souvent celle d'une personne.
      return this.alerts.found({
        app,
        key: 'refused:sender',
        level: 'error',
        title: "L'app veut écrire depuis une adresse qui ne lui est pas ouverte",
        detail:
          "Rien n'est parti. La réponse donnée à l'app dit quelle adresse. Un administrateur peut l'ouvrir à cette app, dans ses réglages.",
      });
    }
    await this.alerts.found({
      app,
      key: 'refused:call',
      // 429 : l'app est suspendue, et n'a plus de place pour ses messages.
      level: e.getStatus() === 429 ? 'error' : 'warn',
      title: "Des demandes d'envoi sont refusées",
      detail: `Rien n'est parti. Réponse donnée à l'app : ${answer}.`,
    });
  }
}
