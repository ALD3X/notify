import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { ChoiceDto } from './preferences.dto.js';
import { PreferencesService } from './preferences.service.js';
import { StyleService } from './style.service.js';

export class ChoicesDto {
  @IsArray() @ArrayMaxSize(1_000) @ValidateNested({ each: true }) @Type(() => ChoiceDto)
  choices: ChoiceDto[];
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
