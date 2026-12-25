import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { MessageStore } from './messages/store.service.js';
import { Needs, SessionGuard } from './session.js';

/** Les états successifs d'un message, du plus récent au plus ancien. */
@Controller('admin/apps/:id/messages/:event/versions')
@UseGuards(SessionGuard)
@Needs('read')
export class VersionsController {
  constructor(private readonly store: MessageStore) {}

  @Get()
  versions(@Param('id') app: string, @Param('event') event: string) {
    return this.store.versions(app, event);
  }

  @Get(':version')
  version(
    @Param('id') app: string,
    @Param('event') event: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.store.version(app, event, String(version));
  }
}
