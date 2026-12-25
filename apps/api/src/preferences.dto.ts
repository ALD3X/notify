import { IsBoolean, IsIn, IsNotEmpty, IsString } from 'class-validator';
import { type Channel, CHANNELS } from './notify/notification.js';

export class UserQuery {
  @IsString() @IsNotEmpty() userId: string;
}

export class ChoiceDto {
  @IsString() @IsNotEmpty() event: string;
  @IsIn(CHANNELS) channel: Channel;
  @IsBoolean() accepted: boolean;
}

export class SetPreferenceDto extends ChoiceDto {
  @IsString() @IsNotEmpty() userId: string;
}
