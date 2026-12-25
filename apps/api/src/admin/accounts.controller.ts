import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AccountsService } from './accounts.service.js';
import { HistoryQuery, InviteDto, RolesDto, UserParams } from './accounts/accounts.dto.js';
import { RolesService } from './accounts/roles.service.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Les personnes et l'historique. Réservé au droit d'administration. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('admin')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly roles: RolesService,
    private readonly history: HistoryService,
  ) {}

  @Get('users')
  users() {
    return this.accounts.users();
  }

  @Post('users')
  async invite(@Me() me: Session, @Body() { email, roles }: InviteDto) {
    const invitation = await this.accounts.invite(me.email, email, roles);
    const detail = await this.roles.roleNames(roles);
    await this.history.record(me.email, 'user.invite', { target: email, detail });
    return invitation;
  }

  @Put('users/:email/roles')
  @HttpCode(204)
  async setRoles(
    @Me() me: Session,
    @Param() { email }: UserParams,
    @Body() { roles }: RolesDto,
  ) {
    await this.accounts.setRoles(me.email, email, roles);
    const detail = await this.roles.roleNames(roles);
    await this.history.record(me.email, 'user.roles', { target: email, detail });
  }

  @Post('users/:email/reset')
  async reset(@Me() me: Session, @Param() { email }: UserParams) {
    const invitation = await this.accounts.reset(me.email, email);
    await this.history.record(me.email, 'user.reset', { target: email });
    return invitation;
  }

  @Delete('users/:email')
  @HttpCode(204)
  async removeUser(@Me() me: Session, @Param() { email }: UserParams) {
    await this.accounts.removeUser(me.email, email);
    await this.history.record(me.email, 'user.remove', { target: email });
  }

  @Get('history')
  getHistory(@Query() query: HistoryQuery) {
    return this.history.list(query);
  }
}
