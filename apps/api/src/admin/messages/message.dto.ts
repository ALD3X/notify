import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { EmailContentDto, EVENT, InboxContentDto, PushContentDto } from './content.dto.js';

const FILLED = /\S/;
const DELAY = { message: 'Le regroupement attend de 1 à 1 440 minutes.' };

export class GroupDto {
  @IsInt(DELAY) @Min(1, DELAY) @Max(1_440, DELAY)
  minutes: number;

  @MaxLength(100, { message: 'Le titre du regroupement fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Donnez un titre au regroupement, comme « {{nombre}} commentaires ».' })
  title: string;
}

export class MessageDto {
  @IsOptional() @IsBoolean()
  anytime?: boolean;

  @IsOptional() @MaxLength(1_000, { message: 'Le lien fait 1 000 caractères au plus.' })
  link?: string | null;

  @IsOptional() @MaxLength(60, { message: 'Ce nom fait 60 caractères au plus.' })
  label?: string | null;

  @IsOptional() @ValidateNested() @Type(() => GroupDto)
  group?: GroupDto | null;

  @IsOptional() @ValidateNested() @Type(() => EmailContentDto)
  email?: EmailContentDto | null;

  @IsOptional() @ValidateNested() @Type(() => PushContentDto)
  push?: PushContentDto | null;

  @IsOptional() @ValidateNested() @Type(() => InboxContentDto)
  inbox?: InboxContentDto | null;
}

export class EventParams {
  @IsString()
  id: string;

  @Matches(...EVENT)
  event: string;
}

export class TestDto {
  @IsOptional() @IsEmail({}, { message: "L'adresse email n'est pas valide." })
  email?: string;

  @IsOptional() @IsString() @MaxLength(200)
  userId?: string;

  @IsOptional() @IsObject()
  data?: Record<string, unknown>;
}
