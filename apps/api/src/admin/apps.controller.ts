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
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AlertsService } from '../alerts/alerts.service.js';
import { formatSender } from '../sender.js';
import { AppsService } from './apps.service.js';
import { HistoryService } from './history.service.js';
import { MessagesService } from './messages.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const FILLED = /\S/;

export class SenderDto {
  @MaxLength(80, { message: "Le nom de l'expéditeur fait 80 caractères au plus." })
  senderName: string;

  @IsEmail({}, { message: "L'adresse de l'expéditeur n'est pas valide." })
  senderEmail: string;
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

export class EmailContentDto {
  @MaxLength(200, { message: "L'objet de l'email fait 200 caractères au plus." })
  @Matches(FILLED, { message: "L'objet de l'email est vide." })
  title: string;

  @MaxLength(200_000, { message: "Le contenu de l'email est trop long." })
  @Matches(FILLED, { message: "Le contenu de l'email est vide." })
  body: string;
}

export class PushContentDto {
  @MaxLength(100, { message: 'Le titre du push fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Le titre du push est vide.' })
  title: string;

  // Un push entier ne peut pas dépasser 4 Ko chez Google et chez Apple.
  @MaxLength(1_000, { message: 'Le texte du push fait 1 000 caractères au plus.' })
  @Matches(FILLED, { message: 'Le texte du push est vide.' })
  body: string;
}

export class MessageDto {
  @IsOptional() @IsBoolean()
  anytime?: boolean;

  @IsOptional() @MaxLength(1_000, { message: 'Le lien fait 1 000 caractères au plus.' })
  link?: string | null;

  @IsOptional() @ValidateNested() @Type(() => EmailContentDto)
  email?: EmailContentDto | null;

  @IsOptional() @ValidateNested() @Type(() => PushContentDto)
  push?: PushContentDto | null;
}

export class EventParams {
  @IsString()
  id: string;

  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/, {
    message:
      "Le nom de l'événement accepte les lettres sans accent, les chiffres, les points et les tirets.",
  })
  event: string;
}

export class TestDto {
  @IsOptional() @IsEmail({}, { message: "L'adresse email n'est pas valide." })
  email?: string;

  @IsOptional() @IsString() @MaxLength(200)
  userId?: string;

  @IsOptional() @IsObject()
  data?: Record<string, unknown>;
}

/** La gestion des apps. Appelé par le dashboard uniquement, comme tout /admin. */
@Controller('admin/apps')
@UseGuards(SessionGuard)
export class AppsController {
  constructor(
    private readonly apps: AppsService,
    private readonly messages: MessagesService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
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
    @Body() { senderName, senderEmail }: SenderDto,
  ) {
    await this.apps.updateSender(app, senderName, senderEmail);
    const target = formatSender(senderName, senderEmail);
    await this.history.record(me.email, 'app.sender', { app, target });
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

  @Put(':id/messages/:event')
  @Needs('write')
  @HttpCode(204)
  async saveMessage(
    @Me() me: Session,
    @Param() { id, event }: EventParams,
    @Body() dto: MessageDto,
  ) {
    const { anytime = false, link = null, email = null, push = null } = dto;
    await this.messages.save(id, event, { anytime, link, email, push });
    // Si le problème vient d'un autre message, l'alerte se rouvre dès que l'app le demande.
    await this.alerts.fixed(id, ['unknown-event', 'blanks'], me.email);
    await this.history.record(me.email, 'message.save', { app: id, target: event });
  }

  @Delete(':id/messages/:event')
  @Needs('delete')
  @HttpCode(204)
  async removeMessage(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('event') event: string,
  ) {
    const removed = await this.messages.remove(app, event);
    if (removed) await this.history.record(me.email, 'message.delete', { app, target: event });
  }

  @Post(':id/messages/:event/test')
  @Needs('write')
  @HttpCode(200)
  async test(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('event') event: string,
    @Body() dto: TestDto,
  ) {
    const report = await this.messages.test(app, event, dto);
    const detail = [dto.email, dto.userId].filter(Boolean).join(', ') || undefined;
    await this.history.record(me.email, 'message.test', { app, target: event, detail });
    return report;
  }
}
