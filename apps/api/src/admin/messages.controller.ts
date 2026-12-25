import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AlertsService } from '../alerts/alerts.service.js';
import type { Format } from '../email.js';
import { StyleService } from '../style.service.js';
import { HistoryService } from './history.service.js';
import { MessagesService } from './messages.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const FILLED = /\S/;
export const EVENT = [
  /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/,
  {
    message:
      "Le nom de l'événement accepte les lettres sans accent, les chiffres, les points et les tirets.",
  },
] as const;
export const COLOR = [
  /^#[0-9a-f]{6}$/i,
  { message: "La couleur s'écrit comme #3ea2f7." },
] as const;
export const FOOTER = [
  2_000,
  { message: 'Le pied de page fait 2 000 caractères au plus.' },
] as const;

export class EmailContentDto {
  @MaxLength(200, { message: "L'objet de l'email fait 200 caractères au plus." })
  @Matches(FILLED, { message: "L'objet de l'email est vide." })
  title: string;

  @MaxLength(200_000, { message: "Le contenu de l'email est trop long." })
  @Matches(FILLED, { message: "Le contenu de l'email est vide." })
  body: string;

  @IsOptional() @IsIn(['text', 'html'])
  format?: Format;

  @IsOptional() @MaxLength(60, { message: 'Le texte du bouton fait 60 caractères au plus.' })
  button?: string | null;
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

export class InboxContentDto {
  @MaxLength(100, { message: 'Le titre affiché dans la cloche fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Le titre affiché dans la cloche est vide.' })
  title: string;

  @MaxLength(1_000, { message: 'Le texte affiché dans la cloche fait 1 000 caractères au plus.' })
  @Matches(FILLED, { message: 'Le texte affiché dans la cloche est vide.' })
  body: string;
}

const DELAY = { message: 'Le regroupement attend de 1 à 1 440 minutes.' };

export class GroupDto {
  @IsInt(DELAY) @Min(1, DELAY) @Max(1_440, DELAY)
  minutes: number;

  @MaxLength(100, { message: 'Le titre du regroupement fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Donnez un titre au regroupement, comme « {{nombre}} commentaires ».' })
  title: string;
}

export class MessageDto {
  @IsOptional() @IsBoolean()
  anytime?: boolean;

  @IsOptional() @MaxLength(1_000, { message: 'Le lien fait 1 000 caractères au plus.' })
  link?: string | null;

  @IsOptional() @MaxLength(60, { message: 'Ce nom fait 60 caractères au plus.' })
  label?: string | null;

  @IsOptional() @ValidateNested() @Type(() => GroupDto)
  group?: GroupDto | null;

  @IsOptional() @ValidateNested() @Type(() => EmailContentDto)
  email?: EmailContentDto | null;

  @IsOptional() @ValidateNested() @Type(() => PushContentDto)
  push?: PushContentDto | null;

  @IsOptional() @ValidateNested() @Type(() => InboxContentDto)
  inbox?: InboxContentDto | null;
}

export class EventParams {
  @IsString()
  id: string;

  @Matches(...EVENT)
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

export class StyleDto {
  @Matches(...COLOR)
  color: string;

  @IsString() @MaxLength(...FOOTER)
  footer: string;

  // new URL(...).origin accepte aussi un port, utile en local.
  @IsOptional()
  @Matches(/^https?:\/\/[^\s/?#@]+\/?$/i, {
    message: "L'adresse du site s'arrête avant la première page, comme https://boutique.fr.",
  })
  siteUrl?: string | null;

  @IsOptional() @IsEmail({}, { message: "L'adresse de réponse n'est pas valide." })
  replyTo?: string | null;

  /** En base64. null pour le retirer, absent pour ne pas y toucher. */
  @IsOptional() @IsString()
  logo?: string | null;
}

/** Un message en cours d'écriture : il peut encore y manquer un titre ou un texte. */
export class DraftContentDto {
  @IsString() @MaxLength(200) title: string;
  @IsString() @MaxLength(200_000) body: string;
  @IsOptional() @IsIn(['text', 'html']) format?: Format;
  @IsOptional() @IsString() @MaxLength(60) button?: string | null;
}

export class PreviewDto {
  @IsOptional() @IsString() @MaxLength(1_000) link?: string | null;
  @IsOptional() @IsString() @MaxLength(60) label?: string | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) email?: DraftContentDto | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) push?: DraftContentDto | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) inbox?: DraftContentDto | null;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  /** Un habillage pas encore enregistré. */
  @IsOptional() @ValidateNested() @Type(() => StyleDto) style?: StyleDto;
}

const readStyle = ({ color, footer, siteUrl, replyTo }: StyleDto) => ({
  color: color.toLowerCase(),
  footer: footer.trim(),
  siteUrl: siteUrl ? new URL(siteUrl).origin : null,
  replyTo: replyTo || null,
});

const readEmail = ({ title, body, format = 'html', button }: DraftContentDto | EmailContentDto) => ({
  title,
  body,
  format,
  button: (format === 'text' && button?.trim()) || null,
});

const readContent = (content?: PushContentDto | null) =>
  content ? { title: content.title, body: content.body } : null;

export const readMessage = (dto: MessageDto) => {
  const { anytime = false, link = null, label = null, group, email, push, inbox } = dto;
  return {
    anytime,
    link,
    label,
    group: group ? { minutes: group.minutes, title: group.title.trim() } : null,
    email: email ? readEmail(email) : null,
    push: readContent(push),
    inbox: readContent(inbox),
  };
};

/** Ce que l'app envoie : ses messages, et l'habillage de ses emails. */
@Controller('admin/apps')
@UseGuards(SessionGuard)
export class MessagesController {
  constructor(
    private readonly messages: MessagesService,
    private readonly style: StyleService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Put(':id/messages/:event')
  @Needs('write')
  @HttpCode(204)
  async save(@Me() me: Session, @Param() { id, event }: EventParams, @Body() dto: MessageDto) {
    await this.messages.save(id, event, readMessage(dto), me.email);
    // Si le problème vient d'un autre message, l'alerte se rouvre dès que l'app le demande.
    await this.alerts.fixed(id, ['unknown-event', 'blanks'], me.email);
    await this.history.record(me.email, 'message.save', { app: id, target: event });
  }

  @Delete(':id/messages/:event')
  @Needs('delete')
  @HttpCode(204)
  async remove(@Me() me: Session, @Param('id') app: string, @Param('event') event: string) {
    const removed = await this.messages.remove(app, event);
    if (removed) await this.history.record(me.email, 'message.delete', { app, target: event });
  }

  /** Ses états successifs, du plus récent au plus ancien. */
  @Get(':id/messages/:event/versions')
  @Needs('read')
  versions(@Param('id') app: string, @Param('event') event: string) {
    return this.messages.versions(app, event);
  }

  @Get(':id/messages/:event/versions/:version')
  @Needs('read')
  version(
    @Param('id') app: string,
    @Param('event') event: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.messages.version(app, event, String(version));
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

  @Post(':id/preview')
  @Needs('read')
  @HttpCode(200)
  preview(@Param('id') app: string, @Body() dto: PreviewDto) {
    const { link = null, label = null, email, push = null, inbox = null, data = {}, style } = dto;
    return this.messages.preview(
      app,
      { link, label, email: email ? readEmail(email) : null, push, inbox },
      data,
      style && { ...readStyle(style), logo: style.logo },
    );
  }

  @Put(':id/style')
  @Needs('write')
  @HttpCode(204)
  async saveStyle(@Me() me: Session, @Param('id') app: string, @Body() dto: StyleDto) {
    await this.style.save(app, readStyle(dto), dto.logo);
    await this.history.record(me.email, 'app.style', { app });
  }
}
