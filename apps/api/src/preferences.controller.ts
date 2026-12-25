import { Body, Controller, Get, HttpCode, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard.js';
import { SetPreferenceDto, UserQuery } from './preferences.dto.js';
import { PreferencesService } from './preferences.service.js';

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
