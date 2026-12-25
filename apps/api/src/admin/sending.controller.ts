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
import { HistoryService } from './history.service.js';
import { SendingService } from './sending.service.js';
import { RelaunchService } from './sending/relaunch.service.js';
import { HoursDto, LimitDto, ResendDto } from './sending/sending.dto.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

@Controller('admin/apps/:id')
@UseGuards(SessionGuard)
@Needs('write')
export class SendingController {
  constructor(
    private readonly sending: SendingService,
    private readonly relaunches: RelaunchService,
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
    await this.relaunches.setHours(app, hours);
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
    if (await this.relaunches.sendNow(app, sendId)) {
      await this.history.record(me.email, 'app.send-now', { app });
    }
  }

  @Post('resend')
  @HttpCode(200)
  async resend(@Me() me: Session, @Param('id') app: string, @Body() dto: ResendDto) {
    const count = await this.relaunches.resend(app, dto);
    if (count) await this.history.record(me.email, 'app.resend', { app, target: String(count) });
    return { count };
  }
}
