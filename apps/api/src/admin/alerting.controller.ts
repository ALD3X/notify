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
  UseGuards,
} from '@nestjs/common';
import { ChannelsService } from '../alerts/channels.service.js';
import { toEmail } from '../alerts/compose.js';
import { AlertDispatcher } from '../alerts/dispatcher.service.js';
import { RulesService } from '../alerts/rules.service.js';
import { SettingsService } from '../alerts/settings.service.js';
import { example, shown } from '../alerts/trial.js';
import { sendMail } from '../mail.js';
import { RuleDto, SettingsDto } from './alerting.dto.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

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
