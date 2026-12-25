import { Body, Controller, Delete, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service.js';
import { StyleService } from '../style.service.js';
import { HistoryService } from './history.service.js';
import { MessagesService } from './messages.service.js';
import { EventParams, MessageDto, TestDto } from './messages/message.dto.js';
import { MessagePreviews } from './messages/preview.service.js';
import { readEmail, readMessage, readStyle } from './messages/read.js';
import { PreviewDto, StyleDto } from './messages/style.dto.js';
import { MessageTrials } from './messages/trial.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Ce que l'app envoie : ses messages, et l'habillage de ses emails. */
@Controller('admin/apps')
@UseGuards(SessionGuard)
export class MessagesController {
  constructor(
    private readonly messages: MessagesService,
    private readonly trials: MessageTrials,
    private readonly previews: MessagePreviews,
    private readonly style: StyleService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Put(':id/messages/:event')
  @Needs('write')
  @HttpCode(204)
  async save(@Me() me: Session, @Param() { id, event }: EventParams, @Body() dto: MessageDto) {
    await this.messages.save(id, event, readMessage(dto), me.email);
    // Si le problème vient d'un autre message, l'alerte se rouvre dès que l'app le demande.
    await this.alerts.fixed(id, ['unknown-event', 'blanks'], me.email);
    await this.history.record(me.email, 'message.save', { app: id, target: event });
  }

  @Delete(':id/messages/:event')
  @Needs('delete')
  @HttpCode(204)
  async remove(@Me() me: Session, @Param('id') app: string, @Param('event') event: string) {
    const removed = await this.messages.remove(app, event);
    if (removed) await this.history.record(me.email, 'message.delete', { app, target: event });
  }

  @Post(':id/messages/:event/test')
  @Needs('write')
  @HttpCode(200)
  async test(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('event') event: string,
    @Body() dto: TestDto,
  ) {
    const report = await this.trials.test(app, event, dto);
    const detail = [dto.email, dto.userId].filter(Boolean).join(', ') || undefined;
    await this.history.record(me.email, 'message.test', { app, target: event, detail });
    return report;
  }

  @Post(':id/preview')
  @Needs('read')
  @HttpCode(200)
  preview(@Param('id') app: string, @Body() dto: PreviewDto) {
    const { link = null, label = null, email, push = null, inbox = null, data = {}, style } = dto;
    return this.previews.preview(
      app,
      { link, label, email: email ? readEmail(email) : null, push, inbox },
      data,
      style && { ...readStyle(style), logo: style.logo },
    );
  }

  @Put(':id/style')
  @Needs('write')
  @HttpCode(204)
  async saveStyle(@Me() me: Session, @Param('id') app: string, @Body() dto: StyleDto) {
    await this.style.save(app, readStyle(dto), dto.logo);
    await this.history.record(me.email, 'app.style', { app });
  }
}
