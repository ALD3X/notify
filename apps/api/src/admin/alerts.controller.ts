import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { type AlertFilter, AlertsService } from '../alerts/alerts.service.js';
import {
  CHANNEL_KINDS,
  type ChannelKind,
  ChannelsService,
} from '../alerts/channels.service.js';
import { type Notice, toEmail } from '../alerts/compose.js';
import { AlertDispatcher } from '../alerts/dispatcher.service.js';
import { type Level, LEVELS } from '../alerts/level.js';
import { type RuleInput, RulesService } from '../alerts/rules.service.js';
import { type AlertSettings, SettingsService } from '../alerts/settings.service.js';
import { type Subscription, WebPushService } from '../alerts/web-push.service.js';
import { sendMail } from '../sendgrid.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

const trimmed = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** Les délais proposés, en minutes. */
const DELAYS = [0, 15, 30, 60];
const REPEATS = [15, 30, 60, 240];

export class AlertsQuery {
  @IsOptional() @IsIn(['open', 'resolved']) state?: 'open' | 'resolved';
  @IsOptional() @IsString() app?: string;
  @IsOptional() @IsUUID() before?: string;
}

export class RuleDto implements RuleInput {
  @trimmed
  @MaxLength(80, { message: 'Le nom de la règle fait 80 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom à la règle.' })
  name: string;

  @IsBoolean() active: boolean;
  @IsIn(LEVELS) level: Level;
  @IsBoolean() everywhere: boolean;
  @IsBoolean() service: boolean;
  @IsArray() @IsString({ each: true }) apps: string[];
  @IsIn(DELAYS) afterMinutes: number;
  @ValidateIf((dto: RuleDto) => dto.repeatMinutes !== null) @IsIn(REPEATS)
  repeatMinutes: number | null;
  @IsArray() @IsUUID(undefined, { each: true }) roles: string[];
  @IsArray() @IsString({ each: true }) users: string[];
  @IsBoolean() byEmail: boolean;
  @IsBoolean() byPush: boolean;
  @IsArray() @IsUUID(undefined, { each: true }) channels: string[];
}

export class ChannelDto {
  @trimmed
  @MaxLength(60, { message: 'Le nom fait 60 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom à ce salon.' })
  name: string;

  @IsIn(CHANNEL_KINDS) kind: ChannelKind;

  @trimmed
  // Un outil interne n'a pas toujours de nom de domaine complet.
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true, require_tld: false },
    { message: "Cette adresse n'est pas valide. Elle commence par https://." },
  )
  @MaxLength(2_000, { message: 'Cette adresse est trop longue.' })
  url: string;
}

export class SettingsDto implements AlertSettings {
  @trimmed
  @MaxLength(80, { message: "Le nom de l'expéditeur fait 80 caractères au plus." })
  senderName: string;

  @trimmed
  @ValidateIf((dto: SettingsDto) => dto.senderEmail !== '')
  @IsEmail({}, { message: "L'adresse de l'expéditeur n'est pas valide." })
  senderEmail: string;

  @trimmed
  @ValidateIf((dto: SettingsDto) => dto.dashboardUrl !== '')
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true, require_tld: false },
    { message: "L'adresse du dashboard n'est pas valide. Elle commence par https://." },
  )
  dashboardUrl: string;
}

export class DeviceDto implements Subscription {
  @IsString() @MaxLength(100) name: string;
  @IsString() @MaxLength(2_000) endpoint: string;
  @IsString() @MaxLength(200) p256dh: string;
  @IsString() @MaxLength(100) auth: string;
}

/** Les alertes que la personne peut voir, et ses propres navigateurs. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('session')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly push: WebPushService,
    private readonly history: HistoryService,
  ) {}

  @Get('alerts')
  list(@Me() { access }: Session, @Query() { state, app, before }: AlertsQuery) {
    const filter: AlertFilter = { resolved: state === 'resolved', app, before };
    return this.alerts.list(access, filter);
  }

  @Get('alerts/:alertId')
  get(@Me() { access }: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    return this.alerts.get(access, id);
  }

  @Post('alerts/:alertId/acknowledge')
  @HttpCode(204)
  async acknowledge(@Me() me: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    const { app, title } = await this.alerts.acknowledge(me.access, id, me.email);
    await this.history.record(me.email, 'alert.acknowledge', {
      app: app ?? undefined,
      target: title,
    });
  }

  @Post('alerts/:alertId/resolve')
  @HttpCode(204)
  async resolve(@Me() me: Session, @Param('alertId', ParseUUIDPipe) id: string) {
    const { app, title } = await this.alerts.resolve(me.access, id, me.email);
    await this.history.record(me.email, 'alert.resolve', {
      app: app ?? undefined,
      target: title,
    });
  }

  @Get('account/devices')
  async devices(@Me() { email }: Session) {
    const [publicKey, devices] = await Promise.all([
      this.push.publicKey(),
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

/** Qui prévenir et comment. Réservé au droit d'administration. */
@Controller('admin/alerting')
@UseGuards(SessionGuard)
@Needs('admin')
export class AlertingController {
  constructor(
    private readonly rules: RulesService,
    private readonly channels: ChannelsService,
    private readonly settings: SettingsService,
    private readonly dispatcher: AlertDispatcher,
    private readonly history: HistoryService,
  ) {}

  @Get()
  async get() {
    const [rules, channels, settings] = await Promise.all([
      this.rules.list(),
      this.channels.list(),
      this.settings.get(),
    ]);
    return { rules, channels, settings, dryRun: process.env.DRY_RUN === 'true' };
  }

  @Post('rules')
  async createRule(@Me() me: Session, @Body() dto: RuleDto) {
    const rule = await this.rules.create(dto);
    this.dispatcher.wake();
    await this.history.record(me.email, 'rule.create', { target: dto.name });
    return rule;
  }

  @Put('rules/:ruleId')
  @HttpCode(204)
  async updateRule(
    @Me() me: Session,
    @Param('ruleId', ParseUUIDPipe) id: string,
    @Body() dto: RuleDto,
  ) {
    await this.rules.update(id, dto);
    this.dispatcher.wake();
    await this.history.record(me.email, 'rule.update', { target: dto.name });
  }

  @Delete('rules/:ruleId')
  @HttpCode(204)
  async removeRule(@Me() me: Session, @Param('ruleId', ParseUUIDPipe) id: string) {
    const target = await this.rules.remove(id);
    await this.history.record(me.email, 'rule.delete', { target });
  }

  @Post('channels')
  async createChannel(@Me() me: Session, @Body() { name, kind, url }: ChannelDto) {
    const channel = await this.channels.create(name, kind, url);
    await this.history.record(me.email, 'channel.create', { target: name });
    return channel;
  }

  @Delete('channels/:channelId')
  @HttpCode(204)
  async removeChannel(@Me() me: Session, @Param('channelId', ParseUUIDPipe) id: string) {
    const target = await this.channels.remove(id);
    if (target) await this.history.record(me.email, 'channel.delete', { target });
  }

  /** Part vraiment, même en simulation : c'est ce que demande la personne. */
  @Post('channels/:channelId/test')
  @HttpCode(204)
  async testChannel(@Me() me: Session, @Param('channelId', ParseUUIDPipe) id: string) {
    const { dashboardUrl } = await this.settings.read();
    await shown(this.channels.send(id, [example(me.email)], dashboardUrl));
  }

  @Put('settings')
  @HttpCode(204)
  async saveSettings(@Me() me: Session, @Body() dto: SettingsDto) {
    await this.settings.save(dto);
    this.dispatcher.wake();
    await this.history.record(me.email, 'alerting.settings', {
      target: dto.senderEmail || undefined,
    });
  }

  /** À la personne qui le demande, et à elle seule. */
  @Post('settings/test')
  @HttpCode(204)
  async testEmail(@Me() { email }: Session) {
    const { from, dashboardUrl } = await this.settings.read();
    if (!from) throw new BadRequestException("Enregistrez d'abord un expéditeur.");
    await shown(
      sendMail({
        ...toEmail([example(email)], dashboardUrl),
        to: email,
        from,
        category: 'alertes',
      }),
    );
  }
}

const example = (email: string): Notice => ({
  id: '',
  kind: 'opened',
  app: null,
  level: 'log',
  title: 'Ceci est un essai',
  detail: `Demandé par ${email}. Les prochaines alertes arriveront comme ce message.`,
  count: 1,
  openedAt: new Date(),
  resolvedAt: null,
  resolvedBy: null,
});

/** Pourquoi l'essai n'est pas parti, prêt à afficher. */
const shown = (sending: Promise<void>) =>
  sending.catch((e: Error) => {
    throw new BadRequestException(`L'essai n'est pas parti : ${e.message}.`);
  });
