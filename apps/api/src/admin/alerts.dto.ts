import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { Subscription } from '../alerts/web-push/subscription.js';

export class AlertsQuery {
  @IsOptional() @IsIn(['open', 'resolved']) state?: 'open' | 'resolved';
  @IsOptional() @IsString() app?: string;
  @IsOptional() @IsUUID() before?: string;
}

export class DeviceDto implements Subscription {
  @IsString() @MaxLength(100) name: string;
  @IsString() @MaxLength(2_000) endpoint: string;
  @IsString() @MaxLength(200) p256dh: string;
  @IsString() @MaxLength(100) auth: string;
}
