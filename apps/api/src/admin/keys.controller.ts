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
import { AppsService } from './apps.service.js';
import { CreateKeyDto } from './apps/apps.dto.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

/** Les clés d'accès d'une app. */
@Controller('admin/apps/:id/keys')
@UseGuards(SessionGuard)
export class KeysController {
  constructor(
    private readonly apps: AppsService,
    private readonly history: HistoryService,
  ) {}

  @Post()
  @Needs('write')
  async addKey(@Me() me: Session, @Param('id') app: string, @Body() { name }: CreateKeyDto) {
    const key = await this.apps.addKey(app, name);
    await this.history.record(me.email, 'key.create', { app, target: name.trim() });
    return key;
  }

  @Delete(':keyId')
  @Needs('delete')
  @HttpCode(204)
  async revokeKey(
    @Me() me: Session,
    @Param('id') app: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
  ) {
    const target = await this.apps.revokeKey(app, keyId);
    if (target) await this.history.record(me.email, 'key.revoke', { app, target });
  }
}
