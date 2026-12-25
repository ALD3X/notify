import { Body, Controller, Delete, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { IsEmail, IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { MicrosoftService } from '../microsoft.service.js';
import { MicrosoftRegistration } from '../microsoft/registration.service.js';
import type { Provider } from '../notify/notification.js';
import { parseSender } from '../sender.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const GUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const DATE = { message: "Indiquez la date d'expiration du secret." };

export class RegistrationDto {
  /** Un identifiant, ou un domaine de l'entreprise. */
  @Matches(new RegExp(`^(${GUID}|[a-z0-9-]+(\\.[a-z0-9-]+)+)$`, 'i'), {
    message: "L'ID de l'annuaire est une suite de 36 caractères, avec des tirets.",
  })
  tenant: string;

  @Matches(new RegExp(`^${GUID}$`, 'i'), {
    message: "L'ID d'application est une suite de 36 caractères, avec des tirets.",
  })
  clientId: string;

  @IsOptional() @IsString() @MaxLength(500, { message: 'Ce secret est trop long.' })
  secret?: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, DATE) @IsISO8601({ strict: true }, DATE)
  expiresOn: string;
}

export class TestMailDto {
  @IsEmail({}, { message: "L'adresse d'envoi n'est pas valide." })
  from: string;
}

/** L'inscription du service chez Microsoft, commune à toutes les apps. */
@Controller('admin/microsoft')
@UseGuards(SessionGuard)
@Needs('admin')
export class MicrosoftController {
  constructor(
    private readonly db: Pool,
    private readonly microsoft: MicrosoftService,
    private readonly registrations: MicrosoftRegistration,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Get()
  async get() {
    const [link, apps] = await Promise.all([
      this.registrations.link(),
      this.db.query<{ id: string; provider: Provider; from: string; senders: string[] }>(
        'SELECT id, email_provider AS provider, email_from AS "from", senders FROM apps ORDER BY id',
      ),
    ]);
    return {
      link,
      canSave: this.registrations.canSave,
      dryRun: process.env.DRY_RUN === 'true',
      apps: apps.rows.map(({ from, provider, ...app }) => ({
        ...app,
        /** Son expéditeur habituel, s'il passe par Microsoft. */
        sender: provider === 'microsoft' ? parseSender(from).email : null,
      })),
    };
  }

  @Put()
  @HttpCode(204)
  async save(@Me() me: Session, @Body() dto: RegistrationDto) {
    await this.registrations.save(dto, me.email);
    await this.alerts.fixed(null, ['refused:microsoft', 'microsoft-key'], me.email);
    await this.history.record(me.email, 'microsoft.save', { target: dto.tenant });
  }

  @Delete()
  @HttpCode(204)
  async remove(@Me() me: Session) {
    const removed = await this.registrations.remove();
    await this.alerts.fixed(null, ['microsoft-key'], me.email);
    if (removed) await this.history.record(me.email, 'microsoft.remove');
  }

  /** L'email va toujours à la personne qui le demande, même en simulation. */
  @Post('test')
  @HttpCode(204)
  async test(@Me() me: Session, @Body() { from }: TestMailDto) {
    await this.microsoft.test(from.toLowerCase(), me.email);
    await this.history.record(me.email, 'microsoft.test', { target: from });
  }
}
