import { Body, Controller, Delete, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service.js';
import { HistoryService } from './history.service.js';
import { FinishDto, StartDto } from './login.controller.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';
import { SsoService } from './sso.service.js';
import { SsoAccess } from './sso/access.service.js';
import { SsoGroups } from './sso/groups.service.js';
import { SsoLinks } from './sso/links.service.js';
import { SsoSettings } from './sso/settings.service.js';
import { RequiredDto, SsoDto, SsoGroupsDto } from './sso/sso.dto.js';
import { SsoTrial } from './sso/trial.service.js';

/** Les réglages de la connexion avec le compte de l'entreprise. Elle-même est dans LoginController. */
@Controller('admin/sso')
@UseGuards(SessionGuard)
@Needs('admin')
export class SsoController {
  constructor(
    private readonly sso: SsoService,
    private readonly links: SsoLinks,
    private readonly groups: SsoGroups,
    private readonly settings: SsoSettings,
    private readonly access: SsoAccess,
    private readonly trials: SsoTrial,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Get()
  async get(@Me() { email, password }: Session) {
    const [links, linked, withoutPassword, groups] = await Promise.all([
      this.links.links(),
      this.links.linked(email),
      this.links.withoutPassword(),
      this.groups.groups(),
    ]);
    return { ...links, canSave: this.links.canSave, me: { linked, password }, withoutPassword, groups };
  }

  @Put()
  @HttpCode(204)
  async save(@Me() me: Session, @Body() dto: SsoDto) {
    const applied = await this.settings.save(dto, me.email);
    if (applied) await this.alerts.fixed(null, ['sso-key'], me.email);
    await this.history.record(me.email, 'sso.save', { target: dto.issuer });
  }

  @Delete('draft')
  @HttpCode(204)
  async discard(@Me() me: Session) {
    if (await this.settings.discard()) await this.history.record(me.email, 'sso.discard');
  }

  @Post('trial/start')
  @HttpCode(200)
  startTrial(@Body() { redirectUri }: StartDto) {
    return this.trials.startTrial(redirectUri);
  }

  @Post('trial/finish')
  @HttpCode(200)
  async finishTrial(@Me() me: Session, @Body() { callback, flow }: FinishDto) {
    const result = await this.trials.finishTrial(callback, flow, me);
    const { sso } = await this.sso.options();
    await this.history.record(me.email, 'sso.open', { target: sso ?? undefined });
    return result;
  }

  @Put('required')
  @HttpCode(204)
  async require(@Me() me: Session, @Body() { required }: RequiredDto) {
    await this.access.require(required, me);
    await this.history.record(me.email, required ? 'sso.required' : 'sso.optional');
  }

  @Put('groups')
  @HttpCode(204)
  async saveGroups(@Me() me: Session, @Body() { groups }: SsoGroupsDto) {
    await this.groups.saveGroups(groups);
    const detail = groups.map(({ name }) => name).join(', ').slice(0, 500) || 'aucun';
    await this.history.record(me.email, 'sso.groups', { detail });
  }

  @Delete()
  @HttpCode(204)
  async remove(@Me() me: Session) {
    const removed = await this.access.remove(me);
    await this.alerts.fixed(null, ['sso', 'sso-key'], me.email);
    if (removed) await this.history.record(me.email, 'sso.remove');
  }
}
