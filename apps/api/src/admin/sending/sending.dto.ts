import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { CHANNELS } from '../../notify/notification.js';
import type { LogFilter } from '../log-matching.js';
import { PeriodQuery } from '../period.js';

const LIMIT = { message: 'La limite est un nombre entier, de 1 à 1 000 000.' };

export class LimitDto {
  /** Messages par heure. null pour ne plus limiter. */
  @ValidateIf((dto: LimitDto) => dto.limit !== null)
  @IsInt(LIMIT) @Min(1, LIMIT) @Max(1_000_000, LIMIT)
  limit: number | null;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HOURS = { message: "Indiquez l'heure de début et l'heure de fin." };

/** Les deux à null : l'app envoie à toute heure. */
export class HoursDto {
  @ValidateIf(({ from, to }: HoursDto) => from !== null || to !== null)
  @Matches(TIME, HOURS)
  from: string | null;

  @ValidateIf(({ from, to }: HoursDto) => from !== null || to !== null)
  @Matches(TIME, HOURS)
  to: string | null;
}

/** Un message précis, ou les mêmes filtres que le journal. */
export class ResendDto extends PeriodQuery implements LogFilter {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
  @IsOptional() @IsString() search?: string;
}
