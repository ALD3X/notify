import { Body, Controller, Delete, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { FirebaseSetupService } from '../firebase-setup.service.js';
import { FirebaseKeyChanges } from '../firebase/key-changes.service.js';
import { FirebaseRegistration } from '../firebase/registration.service.js';
import { parseServiceAccount } from '../service-account.js';
import { FirebaseAppsDto, FirebaseKeyDto, TestPushDto, WebPushKeyDto } from './firebase.dto.js';
import { HistoryService } from './history.service.js';
import { Me, Needs, refusal, type Session, SessionGuard } from './session.js';

/** L'assistant qui prépare les push d'une app. */
@Controller('admin/apps/:id/firebase')
@UseGuards(SessionGuard)
@Needs('write')
export class FirebaseController {
  constructor(
    private readonly keyChanges: FirebaseKeyChanges,
    private readonly setup: FirebaseSetupService,
    private readonly registration: FirebaseRegistration,
    private readonly history: HistoryService,
  ) {}

  @Put()
  async saveKey(@Me() me: Session, @Param('id') app: string, @Body() dto: FirebaseKeyDto) {
    // Reprendre une clé, c'est pouvoir envoyer des push par le projet de cette autre app.
    if (dto.from && !me.access.can('write', dto.from)) throw refusal('write', dto.from);
    const account = dto.from
      ? await this.registration.account(dto.from)
      : parseServiceAccount(dto.json);
    const result = await this.keyChanges.save(app, account, me.email, dto.replaceProject ?? false);
    await this.history.record(me.email, 'firebase.save', { app, target: account.projectId });
    return result;
  }

  @Delete()
  @Needs('delete')
  @HttpCode(204)
  async removeKey(@Me() me: Session, @Param('id') app: string) {
    const target = await this.keyChanges.remove(app);
    if (target) await this.history.record(me.email, 'firebase.remove', { app, target });
  }

  @Put('apps')
  @HttpCode(204)
  async register(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() { web, android, ios }: FirebaseAppsDto,
  ) {
    const wanted = {
      ...(web && { web: app }),
      ...(android && { android }),
      ...(ios && { ios }),
    };
    await this.registration.register(app, wanted);
    const target = Object.keys(wanted).join(', ');
    await this.history.record(me.email, 'firebase.apps', { app, target });
  }

  @Put('web-push-key')
  @HttpCode(204)
  async saveWebPushKey(
    @Me() me: Session,
    @Param('id') app: string,
    @Body() dto: WebPushKeyDto,
  ) {
    await this.registration.saveWebPushKey(app, dto.key);
    await this.history.record(me.email, 'firebase.web-push', { app });
  }

  @Post('test')
  @HttpCode(204)
  test(@Param('id') id: string, @Body() dto: TestPushDto) {
    return this.setup.test(id, dto.fid);
  }
}
