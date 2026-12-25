import {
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
import { RoleDto } from './accounts/accounts.dto.js';
import { describe } from './accounts/describe.js';
import { RolesService } from './accounts/roles.service.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Les rôles et leurs droits. Réservé au droit d'administration. */
@Controller('admin/roles')
@UseGuards(SessionGuard)
@Needs('admin')
export class RolesController {
  constructor(
    private readonly roles: RolesService,
    private readonly history: HistoryService,
  ) {}

  @Get()
  list() {
    return this.roles.roles();
  }

  @Post()
  async createRole(@Me() me: Session, @Body() dto: RoleDto) {
    const role = await this.roles.createRole(me.email, dto);
    await this.history.record(me.email, 'role.create', {
      target: dto.name,
      detail: describe(dto),
    });
    return role;
  }

  @Put(':roleId')
  @HttpCode(204)
  async updateRole(
    @Me() me: Session,
    @Param('roleId', ParseUUIDPipe) id: string,
    @Body() dto: RoleDto,
  ) {
    await this.roles.updateRole(me.email, id, dto);
    await this.history.record(me.email, 'role.update', {
      target: dto.name,
      detail: describe(dto),
    });
  }

  @Delete(':roleId')
  @HttpCode(204)
  async removeRole(@Me() me: Session, @Param('roleId', ParseUUIDPipe) id: string) {
    const target = await this.roles.removeRole(me.email, id);
    await this.history.record(me.email, 'role.delete', { target });
  }
}
