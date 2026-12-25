import { Body, Controller, Get, HttpCode, Post, Put, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AlertReader } from '../alerts/reader.service.js';
import { timezone } from '../config.js';
import { CHANNELS } from '../notify/notification.js';
import type { Access } from './access.js';
import { AuthService } from './auth.service.js';
import { PasswordsService } from './auth/passwords.service.js';
import { HistoryService } from './history.service.js';
import { type LogFilter, STATES } from './log-matching.js';
import { LogService } from './log.service.js';
import { NewPasswordDto } from './login.controller.js';
import { PeriodQuery } from './period.js';
import { Me, Needs, refusal, type Session, SessionGuard } from './session.js';
import { SsoService } from './sso.service.js';
import { StatsService } from './stats.service.js';

export class ChangePasswordDto extends NewPasswordDto {
  @IsString() @MaxLength(200) current: string;
}

export class StatsQuery extends PeriodQuery {
  @IsOptional() @IsString() app?: string;
}

export class LogQuery extends PeriodQuery implements LogFilter {
  @IsOptional() @IsString() app?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
  @IsOptional() @IsIn(STATES) state?: LogFilter['state'];
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsUUID() before?: string;
}

/** Les apps à montrer : celle demandée, sinon toutes celles que la personne peut lire. */
function readable(access: Access, app?: string): string[] | null {
  if (!app) return access.apps('read');
  if (!access.can('read', app)) throw refusal('read', app);
  return [app];
}

/** Appelé par le dashboard uniquement. N'expose pas /admin sur internet. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('session')
export class AdminController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwords: PasswordsService,
    private readonly sso: SsoService,
    private readonly stats: StatsService,
    private readonly log: LogService,
    private readonly history: HistoryService,
    private readonly reader: AlertReader,
  ) {}

  @Post('logout')
  @HttpCode(204)
  logout(@Me() me: Session) {
    return this.auth.logout(me.token);
  }

  @Get('session')
  async session(@Me() { email, password, access }: Session) {
    const { sso, passwords } = await this.sso.options();
    return {
      email,
      sso,
      passwords,
      password: password && passwords,
      admin: access.admin,
      createApps: access.can('write'),
      timezone: timezone(),
      waitingAlerts: await this.reader.waiting(access),
    };
  }

  @Put('account/password')
  @HttpCode(204)
  async changePassword(@Me() me: Session, @Body() dto: ChangePasswordDto) {
    await this.passwords.changePassword(me, dto.current, dto.password);
    await this.history.record(me.email, 'account.password');
  }

  @Get('stats')
  getStats(@Me() { access }: Session, @Query() query: StatsQuery) {
    return this.stats.get(query, readable(access, query.app));
  }

  @Get('notifications')
  getLog(@Me() { access }: Session, @Query() query: LogQuery) {
    return this.log.list(query, readable(access, query.app));
  }
}
