import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service.js';
import { CompareDto, FileDto, ImportDto } from './copy.dto.js';
import { CopyService, type MessagesFile } from './copy.service.js';
import { HistoryService } from './history.service.js';
import { readMessage } from './messages/read.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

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
