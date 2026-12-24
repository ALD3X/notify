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
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AppsService } from './apps.service.js';
import { SessionGuard } from './auth.service.js';
import { MessagesService } from './messages.service.js';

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
  ) {}

  @Get()
  list() {
    return this.apps.list();
  }

  @Post()
  create(@Body() dto: CreateAppDto) {
    return this.apps.create(dto.id, dto.senderName, dto.senderEmail);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.apps.get(id);
  }

  @Patch(':id')
  @HttpCode(204)
  updateSender(@Param('id') id: string, @Body() dto: SenderDto) {
    return this.apps.updateSender(id, dto.senderName, dto.senderEmail);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.apps.remove(id);
  }

  @Post(':id/keys')
  addKey(@Param('id') id: string, @Body() dto: CreateKeyDto) {
    return this.apps.addKey(id, dto.name);
  }

  @Delete(':id/keys/:keyId')
  @HttpCode(204)
  revokeKey(
    @Param('id') id: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
  ) {
    return this.apps.revokeKey(id, keyId);
  }

  @Put(':id/messages/:event')
  @HttpCode(204)
  saveMessage(@Param() { id, event }: EventParams, @Body() dto: MessageDto) {
    return this.messages.save(id, event, dto);
  }

  @Delete(':id/messages/:event')
  @HttpCode(204)
  removeMessage(@Param('id') id: string, @Param('event') event: string) {
    return this.messages.remove(id, event);
  }

  @Post(':id/messages/:event/test')
  @HttpCode(200)
  test(
    @Param('id') id: string,
    @Param('event') event: string,
    @Body() dto: TestDto,
  ) {
    return this.messages.test(id, event, dto);
  }
}
