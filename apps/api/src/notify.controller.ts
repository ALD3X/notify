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
} from '@nestjs/common';
import {
  IsEmail,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import { ApiKeyGuard } from './api-key.guard.js';
import { FirebaseSetupService } from './firebase-setup.service.js';
import { type Device, NotifyService } from './notify.service.js';

export class NotifyDto {
  @IsString() @IsNotEmpty() userId: string;
  @IsString() @IsNotEmpty() event: string;
  /** Unique par événement métier, ex. "order42:shipped" */
  @IsString() @IsNotEmpty() idempotencyKey: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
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
  @HttpCode(202)
  notify(@Req() req: AppRequest, @Body() dto: NotifyDto) {
    return this.service.notify(req.appId, dto);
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
}
