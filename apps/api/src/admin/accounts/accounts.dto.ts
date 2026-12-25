import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { Permission } from '../access.js';
import type { HistoryFilter } from '../history.service.js';
import type { RoleInput } from './account.js';

const lowerCase = Transform(({ value }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value,
);

export class RolesDto {
  @IsArray() @IsUUID(undefined, { each: true })
  roles: string[];
}

export class InviteDto extends RolesDto {
  @lowerCase
  @IsEmail({}, { message: "L'adresse email n'est pas valide." })
  @MaxLength(254, { message: "L'adresse email est trop longue." })
  email: string;

  @ArrayNotEmpty({ message: 'Choisissez au moins un rôle.' })
  declare roles: string[];
}

export class UserParams {
  @lowerCase @IsString()
  email: string;
}

export class PermissionDto implements Permission {
  @IsOptional() @IsString()
  app: string | null = null;

  @IsBoolean() read: boolean;
  @IsBoolean() write: boolean;
  @IsBoolean() delete: boolean;
}

export class RoleDto implements RoleInput {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(60, { message: 'Le nom du rôle fait 60 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom au rôle.' })
  name: string;

  @IsBoolean()
  admin: boolean;

  @IsArray() @ValidateNested({ each: true }) @Type(() => PermissionDto)
  permissions: PermissionDto[];
}

export class HistoryQuery implements HistoryFilter {
  @IsOptional() @IsString() app?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) @MaxLength(18) before?: string;
}
