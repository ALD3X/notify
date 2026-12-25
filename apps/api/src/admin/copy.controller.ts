import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsNotEmptyObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AlertsService } from '../alerts/alerts.service.js';
import { CopyService, FILE_TYPE, type MessagesFile } from './copy.service.js';
import { HistoryService } from './history.service.js';
import { COLOR, EVENT, FOOTER, MessageDto, readMessage } from './messages.controller.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

export class FileMessageDto extends MessageDto {
  @Matches(...EVENT)
  event: string;
}

export class FileStyleDto {
  @Matches(...COLOR)
  color: string;

  @IsString() @MaxLength(...FOOTER)
  footer: string;

  @IsOptional() @IsString()
  logo?: string | null;
}

export class FileDto {
  @Equals(FILE_TYPE, { message: "Ce fichier ne vient pas de l'export des messages." })
  type: typeof FILE_TYPE;

  @IsString()
  app: string;

  @IsArray() @ArrayMaxSize(1_000) @ValidateNested({ each: true }) @Type(() => FileMessageDto)
  messages: FileMessageDto[];

  @IsNotEmptyObject() @ValidateNested() @Type(() => FileStyleDto)
  style: FileStyleDto;
}

export class CompareDto {
  @IsNotEmptyObject() @ValidateNested() @Type(() => FileDto)
  file: FileDto;
}

export class ImportDto extends CompareDto {
  /** Les messages à remplacer ou à ajouter. */
  @IsArray() @IsString({ each: true })
  events: string[];

  /** Remplacer aussi l'habillage des emails. */
  @IsBoolean()
  style: boolean;
}

const readFile = ({ type, app, messages, style }: FileDto): MessagesFile => ({
  type,
  app,
  messages: messages.map((message) => ({ event: message.event, ...readMessage(message) })),
  style: { color: style.color, footer: style.footer, logo: style.logo ?? null },
});

/** Passer des messages d'un environnement à l'autre, par un fichier. */
@Controller('admin/apps/:id')
@UseGuards(SessionGuard)
export class CopyController {
  constructor(
    private readonly copy: CopyService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Get('export')
  @Needs('read')
  export(@Param('id') app: string) {
    return this.copy.export(app);
  }

  @Post('import/compare')
  @Needs('write')
  @HttpCode(200)
  compare(@Param('id') app: string, @Body() { file }: CompareDto) {
    return this.copy.compare(app, readFile(file));
  }

  @Post('import')
  @Needs('write')
  @HttpCode(200)
  async import(@Me() me: Session, @Param('id') app: string, @Body() dto: ImportDto) {
    const events = await this.copy.import(app, readFile(dto.file), dto, me.email);
    await this.alerts.fixed(app, ['unknown-event', 'blanks'], me.email);
    const detail = [...events, ...(dto.style ? ['habillage des emails'] : [])].join(', ');
    await this.history.record(me.email, 'message.import', {
      app,
      target: String(events.length),
      detail: detail.slice(0, 500),
    });
    return { count: events.length };
  }
}
