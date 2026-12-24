import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { FcmService } from '../fcm.service.js';
import { FirebaseSetupService } from '../firebase-setup.service.js';
import { parseServiceAccount } from '../service-account.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, refusal, type Session, SessionGuard } from './session.js';

export class FirebaseKeyDto {
  /** Le contenu du fichier .json, tel quel. */
  @ValidateIf((dto: FirebaseKeyDto) => !dto.from)
  @IsString()
  @MaxLength(20_000, { message: 'Ce fichier est trop gros pour être une clé Firebase.' })
  json: string;

  /** Ou l'app dont il faut reprendre la clé, pour partager son projet Firebase. */
  @IsOptional() @IsString()
  from?: string;

  /** La personne a confirmé le changement de projet Firebase. */
  @IsOptional() @IsBoolean()
  replaceProject?: boolean;
}

/** Les types d'appareils visés. Android et l'iPhone se désignent par leur identifiant. */
export class FirebaseAppsDto {
  @IsBoolean()
  web: boolean;

  @IsOptional()
  @Matches(/^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/, {
    message: 'Le nom du package Android ressemble à fr.entreprise.app.',
  })
  android?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/, {
    message: "Le bundle ID de l'iPhone ressemble à fr.entreprise.app.",
  })
  ios?: string;
}

export class WebPushKeyDto {
  @IsString() @MaxLength(200)
  key: string;
}

export class TestPushDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  fid: string;
}

/** L'assistant qui prépare les push d'une app. */
@Controller('admin/apps/:id/firebase')
@UseGuards(SessionGuard)
@Needs('write')
export class FirebaseController {
  constructor(
    private readonly fcm: FcmService,
    private readonly setup: FirebaseSetupService,
    private readonly history: HistoryService,
  ) {}

  @Put()
  async saveKey(@Me() me: Session, @Param('id') app: string, @Body() dto: FirebaseKeyDto) {
    // Reprendre une clé, c'est pouvoir envoyer des push par le projet de cette autre app.
    if (dto.from && !me.access.can('write', dto.from)) throw refusal('write', dto.from);
    const account = dto.from
      ? await this.setup.account(dto.from)
      : parseServiceAccount(dto.json);
    const result = await this.fcm.save(app, account, me.email, dto.replaceProject ?? false);
    await this.history.record(me.email, 'firebase.save', { app, target: account.projectId });
    return result;
  }

  @Delete()
  @Needs('delete')
  @HttpCode(204)
  async removeKey(@Me() me: Session, @Param('id') app: string) {
    const target = await this.fcm.remove(app);
    if (target) await this.history.record(me.email, 'firebase.remove', { app, target });
  }

  @Put('apps')
  @HttpCode(204)
  async register(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() { web, android, ios }: FirebaseAppsDto,
  ) {
    const wanted = {
      ...(web && { web: app }),
      ...(android && { android }),
      ...(ios && { ios }),
    };
    await this.setup.register(app, wanted);
    const target = Object.keys(wanted).join(', ');
    await this.history.record(me.email, 'firebase.apps', { app, target });
  }

  @Put('web-push-key')
  @HttpCode(204)
  async saveWebPushKey(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() dto: WebPushKeyDto,
  ) {
    await this.setup.saveWebPushKey(app, dto.key);
    await this.history.record(me.email, 'firebase.web-push', { app });
  }

  @Post('test')
  @HttpCode(204)
  test(@Param('id') id: string, @Body() dto: TestPushDto) {
    return this.setup.test(id, dto.fid);
  }
}
