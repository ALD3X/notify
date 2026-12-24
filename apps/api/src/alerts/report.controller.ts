import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiKeyGuard } from '../api-key.guard.js';
import { AlertsService } from './alerts.service.js';
import { type Level, LEVELS } from './level.js';

export class ReportDto {
  @IsIn(LEVELS, { message: `level vaut ${LEVELS.join(', ')}` })
  level: Level;

  @MaxLength(200, { message: 'title fait 200 caractères au plus' })
  @Matches(/\S/, { message: 'title est vide' })
  title: string;

  @IsOptional() @IsString()
  @MaxLength(5_000, { message: 'detail fait 5 000 caractères au plus' })
  detail?: string;

  /** Le même pour toutes les répétitions d'un problème. Le titre, par défaut. */
  @IsOptional()
  @MaxLength(200, { message: 'key fait 200 caractères au plus' })
  @Matches(/\S/, { message: 'key est vide' })
  key?: string;
}

export class SettleDto {
  @IsString() @MaxLength(200)
  key: string;
}

/** Les problèmes que les apps signalent elles-mêmes. */
@Controller('alerts')
@UseGuards(ApiKeyGuard)
export class ReportController {
  constructor(private readonly alerts: AlertsService) {}

  @Post()
  @HttpCode(202)
  report(@Req() { appId }: { appId: string }, @Body() dto: ReportDto) {
    const { level, title, detail = '', key = title } = dto;
    return this.alerts.report({ app: appId, level, title, detail, key });
  }

  @Post('resolve')
  @HttpCode(204)
  settle(@Req() { appId }: { appId: string }, @Body() { key }: SettleDto) {
    return this.alerts.settle(appId, key);
  }
}
