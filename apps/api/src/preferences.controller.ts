import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';
import { ApiKeyGuard } from './api-key.guard.js';
import { type Channel, CHANNELS } from './notify.service.js';
import { PreferencesService } from './preferences.service.js';
import { StyleService } from './style.service.js';

export class UserQuery {
  @IsString() @IsNotEmpty() userId: string;
}

export class ChoiceDto {
  @IsString() @IsNotEmpty() event: string;
  @IsIn(CHANNELS) channel: Channel;
  @IsBoolean() accepted: boolean;
}

export class SetPreferenceDto extends ChoiceDto {
  @IsString() @IsNotEmpty() userId: string;
}

export class ChoicesDto {
  @IsArray() @ArrayMaxSize(1_000) @ValidateNested({ each: true }) @Type(() => ChoiceDto)
  choices: ChoiceDto[];
}

/** Pour une app qui montre ces choix dans ses propres réglages. */
@Controller('preferences')
@UseGuards(ApiKeyGuard)
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  async get(@Req() { appId }: { appId: string }, @Query() { userId }: UserQuery) {
    const [preferences, url] = await Promise.all([
      this.preferences.list(appId, userId),
      this.preferences.link(appId, userId),
    ]);
    return { preferences, url };
  }

  @Put()
  @HttpCode(204)
  set(@Req() { appId }: { appId: string }, @Body() { userId, ...choice }: SetPreferenceDto) {
    return this.preferences.save(appId, userId, [choice]);
  }
}

/** Pour la page publique, que le lien d'un email ouvre sans connexion. Le lien suffit. */
@Controller('public/preferences/:token')
export class PublicPreferencesController {
  constructor(
    private readonly preferences: PreferencesService,
    private readonly style: StyleService,
  ) {}

  @Get()
  async get(@Param('token') token: string) {
    const { app, userId, event } = await this.preferences.owner(token);
    const [{ name, logo }, preferences] = await Promise.all([
      this.style.get(app),
      this.preferences.list(app, userId),
    ]);
    const file = logo && (await this.style.logo(app, logo.updatedAt));
    return {
      name,
      logo: file && `data:${file.type};base64,${file.data}`,
      event,
      preferences,
    };
  }

  @Put()
  @HttpCode(204)
  async save(@Param('token') token: string, @Body() { choices }: ChoicesDto) {
    const { app, userId } = await this.preferences.owner(token);
    await this.preferences.save(app, userId, choices);
  }

  /** Le bouton « Se désinscrire » des messageries : une seule requête, sans page. */
  @Post('unsubscribe')
  @HttpCode(204)
  async unsubscribe(@Param('token') token: string) {
    await this.preferences.unsubscribe(await this.preferences.owner(token));
  }
}
