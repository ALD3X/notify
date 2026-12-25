import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AlertFilter } from '../alerts/alert.js';
import { AlertChanges } from '../alerts/changes.service.js';
import { AlertReader } from '../alerts/reader.service.js';
import { WebPushService } from '../alerts/web-push.service.js';
import { WebPushKeys } from '../alerts/web-push/keys.service.js';
import { AlertsQuery, DeviceDto } from './alerts.dto.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Les alertes que la personne peut voir, et ses propres navigateurs. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('session')
export class AlertsController {
  constructor(
    private readonly reader: AlertReader,
    private readonly changes: AlertChanges,
    private readonly push: WebPushService,
    private readonly vapid: WebPushKeys,
    private readonly history: HistoryService,
  ) {}

  @Get('alerts')
  list(@Me() { access }: Session, @Query() { state, app, before }: AlertsQuery) {
    const filter: AlertFilter = { resolved: state === 'resolved', app, before };
    return this.reader.list(access, filter);
  }

  @Get('alerts/:alertId')
  get(@Me() { access }: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    return this.reader.get(access, id);
  }

  @Post('alerts/:alertId/acknowledge')
  @HttpCode(204)
  async acknowledge(@Me() me: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    const { app, title } = await this.changes.acknowledge(me.access, id, me.email);
    await this.history.record(me.email, 'alert.acknowledge', {
      app: app ?? undefined,
      target: title,
    });
  }

  @Post('alerts/:alertId/resolve')
  @HttpCode(204)
  async resolve(@Me() me: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    const { app, title } = await this.changes.resolve(me.access, id, me.email);
    await this.history.record(me.email, 'alert.resolve', {
      app: app ?? undefined,
      target: title,
    });
  }

  @Get('account/devices')
  async devices(@Me() { email }: Session) {
    const [publicKey, devices] = await Promise.all([
      this.vapid.publicKey(),
      this.push.devices(email),
    ]);
    return { publicKey, devices };
  }

  @Post('account/devices')
  addDevice(@Me() { email }: Session, @Body() { name, ...subscription }: DeviceDto) {
    return this.push.add(email, name, subscription);
  }

  @Delete('account/devices/:deviceId')
  @HttpCode(204)
  removeDevice(@Me() { email }: Session, @Param('deviceId', ParseUUIDPipe) id: string) {
    return this.push.remove(email, id);
  }
}
