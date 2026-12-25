import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ChannelsService } from '../alerts/channels.service.js';
import { SettingsService } from '../alerts/settings.service.js';
import { example, shown } from '../alerts/trial.js';
import { ChannelDto } from './alerting.dto.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Les salons où envoyer les alertes. Réservé au droit d'administration. */
@Controller('admin/alerting/channels')
@UseGuards(SessionGuard)
@Needs('admin')
export class AlertChannelsController {
  constructor(
    private readonly channels: ChannelsService,
    private readonly settings: SettingsService,
    private readonly history: HistoryService,
  ) {}

  @Post()
  async createChannel(@Me() me: Session, @Body() { name, kind, url }: ChannelDto) {
    const channel = await this.channels.create(name, kind, url);
    await this.history.record(me.email, 'channel.create', { target: name });
    return channel;
  }

  @Delete(':channelId')
  @HttpCode(204)
  async removeChannel(@Me() me: Session, @Param('channelId', ParseUUIDPipe) id: string) {
    const target = await this.channels.remove(id);
    if (target) await this.history.record(me.email, 'channel.delete', { target });
  }

  /** Part vraiment, même en simulation : c'est ce que demande la personne. */
  @Post(':channelId/test')
  @HttpCode(204)
  async testChannel(@Me() me: Session, @Param('channelId', ParseUUIDPipe) id: string) {
    const { dashboardUrl } = await this.settings.read();
    await shown(this.channels.send(id, [example(me.email)], dashboardUrl));
  }
}
