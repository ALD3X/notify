import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  Matches,
  MaxLength,
} from 'class-validator';
import { AlertsService } from '../alerts/alerts.service.js';
import { type Provider, PROVIDERS } from '../notify.service.js';
import { formatSender } from '../sender.js';
import { AppsService } from './apps.service.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const FILLED = /\S/;

export class SenderDto {
  @MaxLength(80, { message: "Le nom de l'expéditeur fait 80 caractères au plus." })
  senderName: string;

  @IsEmail({}, { message: "L'adresse de l'expéditeur n'est pas valide." })
  senderEmail: string;
}

export class UpdateSenderDto extends SenderDto {
  @IsOptional() @IsIn(PROVIDERS)
  provider?: Provider;
}

export class SendersDto {
  @IsArray()
  @ArrayMaxSize(100, { message: 'La liste accepte 100 adresses au plus.' })
  @Matches(/^[^\s@,;<>"]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i, {
    each: true,
    message:
      'Écrivez une adresse par ligne, comme support@entreprise.fr, ou @entreprise.fr pour tout le domaine.',
  })
  senders: string[];
}

export class CreateAppDto extends SenderDto {
  @Matches(/^[a-z0-9][a-z0-9_-]{0,39}$/, {
    message:
      "L'identifiant accepte les minuscules, les chiffres et les tirets, sur 40 caractères au plus.",
  })
  id: string;
}

export class CreateKeyDto {
  @MaxLength(60, { message: 'Le nom de la clé fait 60 caractères au plus.' })
  @Matches(FILLED, { message: 'Donnez un nom à la clé.' })
  name: string;
}

/** La gestion des apps. Appelé par le dashboard uniquement, comme tout /admin. */
@Controller('admin/apps')
@UseGuards(SessionGuard)
export class AppsController {
  constructor(
    private readonly apps: AppsService,
    private readonly history: HistoryService,
    private readonly alerts: AlertsService,
  ) {}

  @Get()
  @Needs('session')
  list(@Me() { access }: Session) {
    return this.apps.list(access);
  }

  @Post()
  @Needs('write')
  async create(@Me() me: Session, @Body() dto: CreateAppDto) {
    const key = await this.apps.create(dto.id, dto.senderName, dto.senderEmail);
    await this.history.record(me.email, 'app.create', { app: dto.id });
    return key;
  }

  @Get(':id')
  @Needs('read')
  get(@Me() { access }: Session, @Param('id') id: string) {
    return this.apps.get(id, access);
  }

  @Patch(':id')
  @Needs('write')
  @HttpCode(204)
  async updateSender(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() { senderName, senderEmail, provider }: UpdateSenderDto,
  ) {
    await this.apps.updateSender(app, senderName, senderEmail, provider);
    const target = formatSender(senderName, senderEmail);
    const detail = provider === 'microsoft' ? 'Par Microsoft 365' : undefined;
    await this.history.record(me.email, 'app.sender', { app, target, detail });
  }

  /** Écrire au nom d'une personne se décide pour l'entreprise, pas pour une app. */
  @Put(':id/senders')
  @Needs('admin')
  @HttpCode(204)
  async saveSenders(@Me() me: Session, @Param('id') app: string, @Body() dto: SendersDto) {
    const senders = await this.apps.saveSenders(app, dto.senders);
    await this.alerts.fixed(app, ['refused:sender', 'refused:mailbox'], me.email);
    const target = senders.join(', ') || undefined;
    await this.history.record(me.email, 'app.senders', { app, target });
  }

  @Delete(':id')
  @Needs('delete')
  @HttpCode(204)
  async remove(@Me() me: Session, @Param('id') app: string) {
    await this.apps.remove(app);
    await this.history.record(me.email, 'app.delete', { app });
  }

  @Post(':id/keys')
  @Needs('write')
  async addKey(@Me() me: Session, @Param('id') app: string, @Body() { name }: CreateKeyDto) {
    const key = await this.apps.addKey(app, name);
    await this.history.record(me.email, 'key.create', { app, target: name.trim() });
    return key;
  }

  @Delete(':id/keys/:keyId')
  @Needs('delete')
  @HttpCode(204)
  async revokeKey(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
  ) {
    const target = await this.apps.revokeKey(app, keyId);
    if (target) await this.history.record(me.email, 'key.revoke', { app, target });
  }
}
