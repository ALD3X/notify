import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { CHANNELS } from '../notify.service.js';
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

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HOURS = { message: "Indiquez l'heure de début et l'heure de fin." };

/** Les deux à null : l'app envoie à toute heure. */
export class HoursDto {
  @ValidateIf(({ from, to }: HoursDto) => from !== null || to !== null)
  @Matches(TIME, HOURS)
  from: string | null;

  @ValidateIf(({ from, to }: HoursDto) => from !== null || to !== null)
  @Matches(TIME, HOURS)
  to: string | null;
}

/** Un message précis, ou les mêmes filtres que le journal. */
export class ResendDto extends PeriodQuery implements LogFilter {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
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

  @Put('hours')
  @HttpCode(204)
  async setHours(@Me() me: Session, @Param('id') app: string, @Body() { from, to }: HoursDto) {
    // Minuit, en heure de fin, est la fin de la journée.
    const hours = from && to ? { from, to: to === '00:00' ? '24:00' : to } : null;
    if (hours && hours.from >= hours.to) {
      throw new BadRequestException("L'heure de fin doit suivre l'heure de début.");
    }
    await this.sending.setHours(app, hours);
    const target = hours ? `de ${from} à ${to}` : 'à toute heure';
    await this.history.record(me.email, 'app.hours', { app, target });
  }

  @Post('sends/:sendId/now')
  @HttpCode(204)
  async sendNow(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('sendId', ParseUUIDPipe) sendId: string,
  ) {
    if (await this.sending.sendNow(app, sendId)) {
      await this.history.record(me.email, 'app.send-now', { app });
    }
  }

  @Post('resend')
  @HttpCode(200)
  async resend(@Me() me: Session, @Param('id') app: string, @Body() dto: ResendDto) {
    const count = await this.sending.resend(app, dto);
    if (count) await this.history.record(me.email, 'app.resend', { app, target: String(count) });
    return { count };
  }
}
