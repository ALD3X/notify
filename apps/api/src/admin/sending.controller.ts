import { Body, Controller, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import { HistoryService } from './history.service.js';
import type { LogFilter } from './log.service.js';
import { PeriodQuery } from './period.js';
import { SendingService } from './sending.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

const LIMIT = { message: 'La limite est un nombre entier, de 1 à 1 000 000.' };

export class LimitDto {
  /** Messages par heure. null pour ne plus limiter. */
  @ValidateIf((dto: LimitDto) => dto.limit !== null)
  @IsInt(LIMIT) @Min(1, LIMIT) @Max(1_000_000, LIMIT)
  limit: number | null;
}

/** Un message précis, ou les mêmes filtres que le journal. */
export class ResendDto extends PeriodQuery implements LogFilter {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsIn(['email', 'push']) channel?: string;
  @IsOptional() @IsString() search?: string;
}

@Controller('admin/apps/:id')
@UseGuards(SessionGuard)
@Needs('write')
export class SendingController {
  constructor(
    private readonly sending: SendingService,
    private readonly history: HistoryService,
  ) {}

  @Post('pause')
  @HttpCode(204)
  async pause(@Me() me: Session, @Param('id') app: string) {
    await this.sending.pause(app, me.email);
    await this.history.record(me.email, 'app.pause', { app });
  }

  @Post('resume')
  @HttpCode(204)
  async resume(@Me() me: Session, @Param('id') app: string) {
    await this.sending.resume(app, me.email);
    await this.history.record(me.email, 'app.resume', { app });
  }

  @Post('discard')
  @HttpCode(200)
  async discard(@Me() me: Session, @Param('id') app: string) {
    const count = await this.sending.discard(app, me.email);
    await this.history.record(me.email, 'app.discard', { app, target: String(count) });
    return { count };
  }

  @Put('limit')
  @HttpCode(204)
  async setLimit(@Me() me: Session, @Param('id') app: string, @Body() { limit }: LimitDto) {
    await this.sending.setLimit(app, limit);
    const target = limit === null ? 'aucune' : `${limit} par heure`;
    await this.history.record(me.email, 'app.limit', { app, target });
  }

  @Post('resend')
  @HttpCode(200)
  async resend(@Me() me: Session, @Param('id') app: string, @Body() dto: ResendDto) {
    const count = await this.sending.resend(app, dto);
    if (count) await this.history.record(me.email, 'app.resend', { app, target: String(count) });
    return { count };
  }
}
