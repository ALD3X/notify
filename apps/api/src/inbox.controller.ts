import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { ApiKeyGuard } from './api-key.guard.js';
import { InboxService } from './inbox.service.js';

export class InboxQuery {
  @IsString() @IsNotEmpty() userId: string;
  @IsOptional() @IsUUID() before?: string;
}

export class ReadDto {
  @IsString() @IsNotEmpty() userId: string;
  /** Sans eux, tout est lu. */
  @IsOptional() @IsArray() @ArrayMaxSize(1_000) @IsUUID(undefined, { each: true }) ids?: string[];
}

/** Appelé par le serveur de l'app, qui sait quel utilisateur est connecté. */
@Controller('inbox')
@UseGuards(ApiKeyGuard)
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(@Req() { appId }: { appId: string }, @Query() { userId, before }: InboxQuery) {
    return this.inbox.list(appId, userId, before);
  }

  @Post('read')
  @HttpCode(204)
  markRead(@Req() { appId }: { appId: string }, @Body() { userId, ids }: ReadDto) {
    return this.inbox.markRead(appId, userId, ids);
  }
}
