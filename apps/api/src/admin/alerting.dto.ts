import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CHANNEL_KINDS, type ChannelKind } from '../alerts/channels.service.js';
import { type Level, LEVELS } from '../alerts/level.js';
import type { RuleInput } from '../alerts/rule-input.js';
import type { AlertSettings } from '../alerts/settings.service.js';

const trimmed = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** Les délais proposés, en minutes. */
const DELAYS = [0, 15, 30, 60];
const REPEATS = [15, 30, 60, 240];

export class RuleDto implements RuleInput {
  @trimmed
  @MaxLength(80, { message: 'Le nom de la règle fait 80 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom à la règle.' })
  name: string;

  @IsBoolean() active: boolean;
  @IsIn(LEVELS) level: Level;
  @IsBoolean() everywhere: boolean;
  @IsBoolean() service: boolean;
  @IsArray() @IsString({ each: true }) apps: string[];
  @IsIn(DELAYS) afterMinutes: number;
  @ValidateIf((dto: RuleDto) => dto.repeatMinutes !== null) @IsIn(REPEATS)
  repeatMinutes: number | null;
  @IsArray() @IsUUID(undefined, { each: true }) roles: string[];
  @IsArray() @IsString({ each: true }) users: string[];
  @IsBoolean() byEmail: boolean;
  @IsBoolean() byPush: boolean;
  @IsArray() @IsUUID(undefined, { each: true }) channels: string[];
}

export class ChannelDto {
  @trimmed
  @MaxLength(60, { message: 'Le nom fait 60 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom à ce salon.' })
  name: string;

  @IsIn(CHANNEL_KINDS) kind: ChannelKind;

  @trimmed
  // Un outil interne n'a pas toujours de nom de domaine complet.
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true, require_tld: false },
    { message: "Cette adresse n'est pas valide. Elle commence par https://." },
  )
  @MaxLength(2_000, { message: 'Cette adresse est trop longue.' })
  url: string;
}

export class SettingsDto implements AlertSettings {
  @trimmed
  @MaxLength(80, { message: "Le nom de l'expéditeur fait 80 caractères au plus." })
  senderName: string;

  @trimmed
  @ValidateIf((dto: SettingsDto) => dto.senderEmail !== '')
  @IsEmail({}, { message: "L'adresse de l'expéditeur n'est pas valide." })
  senderEmail: string;

  @trimmed
  @ValidateIf((dto: SettingsDto) => dto.dashboardUrl !== '')
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true, require_tld: false },
    { message: "L'adresse du dashboard n'est pas valide. Elle commence par https://." },
  )
  dashboardUrl: string;
}
