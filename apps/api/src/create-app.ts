import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BadRequestException,
  type ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { ApiKeyGuard } from './api-key.guard.js';
import { AppModule } from './app.module.js';
import { migrate } from './migrate.js';

/** Les messages des DTO, sans le nom du champ que Nest ajoute devant. */
const messages = (errors: ValidationError[]): string[] =>
  errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...messages(e.children ?? []),
  ]);

/** Crée l'app et met la base à jour. Les workers démarrent avec listen(). */
export async function createApp() {
  for (const name of ['DATABASE_URL', 'REDIS_URL']) {
    if (!process.env[name]) throw new Error(`Variable manquante : ${name}`);
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // la signature de SendGrid porte sur le corps exact
  });
  // Un fichier de messages réunit parfois beaucoup d'emails en HTML.
  app.useBodyParser('json', {
    limit: '5mb',
    type: (req: IncomingMessage) => Boolean(req.url?.startsWith('/admin/')),
  });
  // Des pièces jointes. La clé se vérifie avant de lire autant de données d'un inconnu.
  const keys = app.get(ApiKeyGuard);
  app.use('/notify', (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
    const size = Number(req.headers['content-length'] ?? Infinity);
    if (req.method !== 'POST' || size <= 1024 * 1024) return next();
    keys.appOf(req.headers['x-api-key']).then((app) => {
      if (app) return next();
      res.writeHead(401, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({ message: 'Unauthorized', statusCode: 401 }));
    }, next);
  });
  app.useBodyParser('json', {
    limit: '8mb',
    type: (req: IncomingMessage) => Boolean(req.url?.startsWith('/notify')),
  });
  app.useBodyParser('json', { limit: '1mb' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      stopAtFirstError: true,
      exceptionFactory: (errors) => new BadRequestException(messages(errors)),
    }),
  );
  app.enableShutdownHooks(); // laisse les jobs en cours se terminer
  await migrate(app.get(Pool));
  return app;
}
