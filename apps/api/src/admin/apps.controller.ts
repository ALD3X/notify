import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service.js';
import { formatSender } from '../sender.js';
import { AppsService } from './apps.service.js';
import { CreateAppDto, SendersDto, UpdateSenderDto } from './apps/apps.dto.js';
import { AppDetails } from './apps/details.service.js';
import { AppSenders } from './apps/senders.service.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** La gestion des apps. Appelé par le dashboard uniquement, comme tout /admin. */
@Controller('admin/apps')
@UseGuards(SessionGuard)
export class AppsController {
  constructor(
    private readonly apps: AppsService,
    private readonly details: AppDetails,
    private readonly senders: AppSenders,
    private readonly history: HistoryService,
    private readonly alerts: AlertsService,
  ) {}

  @Get()
  @Needs('session')
  list(@Me() { access }: Session) {
    return this.apps.list(access);
  }

  @Post()
  @Needs('write')
  async create(@Me() me: Session, @Body() dto: CreateAppDto) {
    const key = await this.apps.create(dto.id, dto.senderName, dto.senderEmail);
    await this.history.record(me.email, 'app.create', { app: dto.id });
    return key;
  }

  @Get(':id')
  @Needs('read')
  get(@Me() { access }: Session, @Param('id') id: string) {
    return this.details.get(id, access);
  }

  @Patch(':id')
  @Needs('write')
  @HttpCode(204)
  async updateSender(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() { senderName, senderEmail, provider }: UpdateSenderDto,
  ) {
    await this.senders.updateSender(app, senderName, senderEmail, provider);
    const target = formatSender(senderName, senderEmail);
    const detail = provider === 'microsoft' ? 'Par Microsoft 365' : undefined;
    await this.history.record(me.email, 'app.sender', { app, target, detail });
  }

  /** Écrire au nom d'une personne se décide pour l'entreprise, pas pour une app. */
  @Put(':id/senders')
  @Needs('admin')
  @HttpCode(204)
  async saveSenders(@Me() me: Session, @Param('id') app: string, @Body() dto: SendersDto) {
    const senders = await this.senders.saveSenders(app, dto.senders);
    await this.alerts.fixed(app, ['refused:sender', 'refused:mailbox'], me.email);
    const target = senders.join(', ') || undefined;
    await this.history.record(me.email, 'app.senders', { app, target });
  }

  @Delete(':id')
  @Needs('delete')
  @HttpCode(204)
  async remove(@Me() me: Session, @Param('id') app: string) {
    await this.apps.remove(app);
    await this.history.record(me.email, 'app.delete', { app });
  }
}
