import {
  BadRequestException,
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
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { RefusedCalls } from './alerts/refused-calls.interceptor.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { FirebaseSetupService } from './firebase-setup.service.js';
import { type Device, NotifyService } from './notify.service.js';

export class NotifyDto {
  @IsString() @IsNotEmpty() userId: string;
  @IsString() @IsNotEmpty() event: string;
  /** Unique par événement métier, ex. "order42:shipped" */
  @IsString() @IsNotEmpty() idempotencyKey: string;
  @IsOptional() @IsEmail() email?: string;
  /**
   * La boîte Microsoft 365 qui écrit : celle de la personne connectée, ou une adresse partagée.
   * Sans elle, l'expéditeur de l'app.
   */
  @IsOptional() @IsEmail() from?: string;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  /** Durée d'intérêt du message, en secondes. Au plus 28 jours, la limite de Firebase. */
  @IsOptional() @IsInt() @Min(1) @Max(28 * 24 * 3600) ttl?: number;
  /** Date d'envoi souhaitée. Sans elle, dès que possible. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/, {
    message: 'sendAt doit être une date avec son fuseau, comme 2027-01-04T09:00:00+01:00',
  })
  sendAt?: string;
}

export class CancelDto {
  @IsString() @IsNotEmpty() idempotencyKey: string;
}

export class ForgetDto {
  @IsString() @IsNotEmpty() userId: string;
}

/**
 * L'appareil est désigné par son FID (Firebase Installation ID).
 * Le token d'enregistrement, déprécié par Firebase, reste accepté.
 */
export class DeviceDto {
  @IsOptional() @IsString() @IsNotEmpty() fid?: string;
  @IsOptional() @IsString() @IsNotEmpty() token?: string;
}

export class AddDeviceDto extends DeviceDto {
  @IsString() @IsNotEmpty() userId: string;
}

function parseDevice({ fid, token }: DeviceDto): Device {
  if (fid && !token) return { id: fid, isFid: true };
  if (token && !fid) return { id: token, isFid: false };
  throw new BadRequestException('Il faut soit fid, soit token');
}

type AppRequest = { appId: string };

@Controller()
@UseGuards(ApiKeyGuard)
export class NotifyController {
  constructor(
    private readonly service: NotifyService,
    private readonly firebase: FirebaseSetupService,
  ) {}

  @Post('notify')
  @UseInterceptors(RefusedCalls)
  @HttpCode(202)
  notify(@Req() req: AppRequest, @Body() dto: NotifyDto) {
    return this.service.notify(req.appId, dto);
  }

  /** Pour vérifier les appels d'une app avant de la déployer : client/notify-types.mjs. */
  @Get('events')
  async events(@Req() req: AppRequest) {
    return { events: await this.service.events(req.appId) };
  }

  /** Annule un message qui n'est pas encore parti. */
  @Delete('notify')
  async cancel(@Req() req: AppRequest, @Body() dto: CancelDto) {
    return { canceled: await this.service.cancel(req.appId, dto.idempotencyKey) };
  }

  @Post('devices')
  @HttpCode(204)
  addDevice(@Req() req: AppRequest, @Body() dto: AddDeviceDto) {
    return this.service.addDevice(req.appId, dto.userId, parseDevice(dto));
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
    return this.service.removeDevices(req.appId, [parseDevice(dto).id]);
  }

  /** À appeler quand un utilisateur supprime son compte. */
  @Delete('users')
  @HttpCode(204)
  forgetUser(@Req() req: AppRequest, @Body() dto: ForgetDto) {
    return this.service.forgetUser(req.appId, dto.userId);
  }
}
