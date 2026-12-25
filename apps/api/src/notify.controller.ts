import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RefusedCalls } from './alerts/refused-calls.interceptor.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { FirebaseSetupService } from './firebase-setup.service.js';
import { NotifyService } from './notify.service.js';
import { AddDeviceDto, DeviceDto, ForgetDto, parseDevice } from './notify/devices.dto.js';
import { DevicesService } from './notify/devices.service.js';
import { EventsService } from './notify/events.service.js';
import { CancelDto, NotifyDto, NotifyManyDto } from './notify/notify.dto.js';

type AppRequest = { appId: string };

@Controller()
@UseGuards(ApiKeyGuard)
export class NotifyController {
  constructor(
    private readonly service: NotifyService,
    private readonly templates: EventsService,
    private readonly devices: DevicesService,
    private readonly firebase: FirebaseSetupService,
  ) {}

  @Post('notify')
  @UseInterceptors(RefusedCalls)
  @HttpCode(202)
  notify(@Req() req: AppRequest, @Body() dto: NotifyDto) {
    return this.service.notify(req.appId, dto);
  }

  /** Le même message à plusieurs personnes. Si une ligne est fausse, rien n'est accepté. */
  @Post('notify/batch')
  @UseInterceptors(RefusedCalls)
  @HttpCode(202)
  notifyMany(@Req() req: AppRequest, @Body() dto: NotifyManyDto) {
    return this.service.notifyMany(req.appId, dto);
  }

  /** Pour vérifier les appels d'une app avant de la déployer : client/notify-types.mjs. */
  @Get('events')
  async events(@Req() req: AppRequest) {
    return { events: await this.templates.events(req.appId) };
  }

  /** Annule un message qui n'est pas encore parti. */
  @Delete('notify')
  async cancel(@Req() req: AppRequest, @Body() dto: CancelDto) {
    return { canceled: await this.service.cancel(req.appId, dto.idempotencyKey) };
  }

  @Post('devices')
  @HttpCode(204)
  addDevice(@Req() req: AppRequest, @Body() dto: AddDeviceDto) {
    return this.devices.addDevice(req.appId, dto.userId, parseDevice(dto));
  }

  /** Les réglages Firebase à donner au navigateur, pour qu'il s'inscrive aux push. */
  @Get('devices/config')
  webPushConfig(@Req() req: AppRequest) {
    return this.firebase.webPushConfig(req.appId);
  }

  /** À appeler à la déconnexion. */
  @Delete('devices')
  @HttpCode(204)
  removeDevice(@Req() req: AppRequest, @Body() dto: DeviceDto) {
    return this.devices.removeDevices(req.appId, [parseDevice(dto).id]);
  }

  /** À appeler quand un utilisateur supprime son compte. */
  @Delete('users')
  @HttpCode(204)
  forgetUser(@Req() req: AppRequest, @Body() dto: ForgetDto) {
    return this.devices.forgetUser(req.appId, dto.userId);
  }
}
