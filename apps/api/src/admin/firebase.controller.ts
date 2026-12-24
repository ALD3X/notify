import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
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
import { type AdminRequest, SessionGuard } from './auth.service.js';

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
export class FirebaseController {
  constructor(
    private readonly fcm: FcmService,
    private readonly setup: FirebaseSetupService,
  ) {}

  @Put()
  async saveKey(
    @Param('id') id: string,
    @Body() dto: FirebaseKeyDto,
    @Req() req: AdminRequest,
  ) {
    const account = dto.from
      ? await this.setup.account(dto.from)
      : parseServiceAccount(dto.json);
    return this.fcm.save(id, account, req.session.email, dto.replaceProject ?? false);
  }

  @Delete()
  @HttpCode(204)
  removeKey(@Param('id') id: string) {
    return this.fcm.remove(id);
  }

  @Put('apps')
  @HttpCode(204)
  register(@Param('id') id: string, @Body() { web, android, ios }: FirebaseAppsDto) {
    return this.setup.register(id, {
      ...(web && { web: id }),
      ...(android && { android }),
      ...(ios && { ios }),
    });
  }

  @Put('web-push-key')
  @HttpCode(204)
  saveWebPushKey(@Param('id') id: string, @Body() dto: WebPushKeyDto) {
    return this.setup.saveWebPushKey(id, dto.key);
  }

  @Post('test')
  @HttpCode(204)
  test(@Param('id') id: string, @Body() dto: TestPushDto) {
    return this.setup.test(id, dto.fid);
  }
}
