import { BadRequestException } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { Device } from './notification.js';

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

export function parseDevice({ fid, token }: DeviceDto): Device {
  if (fid && !token) return { id: fid, isFid: true };
  if (token && !fid) return { id: token, isFid: false };
  throw new BadRequestException('Il faut soit fid, soit token');
}
