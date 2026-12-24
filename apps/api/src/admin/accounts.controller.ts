import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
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
import type { Permission, Right } from './access.js';
import { AccountsService, type RoleInput } from './accounts.service.js';
import { type HistoryFilter, HistoryService } from './history.service.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';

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

const RIGHTS: [Right, string][] = [
  ['read', 'lire'],
  ['write', 'modifier'],
  ['delete', 'supprimer'],
];

/** « administration », ou « toutes les apps : lire ; boutique : lire, modifier » */
function describe({ admin, permissions }: RoleInput): string {
  if (admin) return 'administration';
  const lines = permissions.flatMap((p) => {
    const rights = RIGHTS.filter(([right]) => p[right]).map(([, name]) => name);
    return rights.length ? `${p.app ?? 'toutes les apps'} : ${rights.join(', ')}` : [];
  });
  return lines.join(' ; ') || 'aucun droit';
}

/** Les personnes, leurs rôles et l'historique. Réservé au droit d'administration. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('admin')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly history: HistoryService,
  ) {}

  @Get('users')
  users() {
    return this.accounts.users();
  }

  @Post('users')
  async invite(@Me() me: Session, @Body() { email, roles }: InviteDto) {
    const invitation = await this.accounts.invite(me.email, email, roles);
    const detail = await this.accounts.roleNames(roles);
    await this.history.record(me.email, 'user.invite', { target: email, detail });
    return invitation;
  }

  @Put('users/:email/roles')
  @HttpCode(204)
  async setRoles(
    @Me() me: Session,
    @Param() { email }: UserParams,
    @Body() { roles }: RolesDto,
  ) {
    await this.accounts.setRoles(me.email, email, roles);
    const detail = await this.accounts.roleNames(roles);
    await this.history.record(me.email, 'user.roles', { target: email, detail });
  }

  @Post('users/:email/reset')
  async reset(@Me() me: Session, @Param() { email }: UserParams) {
    const invitation = await this.accounts.reset(me.email, email);
    await this.history.record(me.email, 'user.reset', { target: email });
    return invitation;
  }

  @Delete('users/:email')
  @HttpCode(204)
  async removeUser(@Me() me: Session, @Param() { email }: UserParams) {
    await this.accounts.removeUser(me.email, email);
    await this.history.record(me.email, 'user.remove', { target: email });
  }

  @Get('roles')
  roles() {
    return this.accounts.roles();
  }

  @Post('roles')
  async createRole(@Me() me: Session, @Body() dto: RoleDto) {
    const role = await this.accounts.createRole(me.email, dto);
    await this.history.record(me.email, 'role.create', {
      target: dto.name,
      detail: describe(dto),
    });
    return role;
  }

  @Put('roles/:roleId')
  @HttpCode(204)
  async updateRole(
    @Me() me: Session,
    @Param('roleId', ParseUUIDPipe) id: string,
    @Body() dto: RoleDto,
  ) {
    await this.accounts.updateRole(me.email, id, dto);
    await this.history.record(me.email, 'role.update', {
      target: dto.name,
      detail: describe(dto),
    });
  }

  @Delete('roles/:roleId')
  @HttpCode(204)
  async removeRole(@Me() me: Session, @Param('roleId', ParseUUIDPipe) id: string) {
    const target = await this.accounts.removeRole(me.email, id);
    await this.history.record(me.email, 'role.delete', { target });
  }

  @Get('history')
  getHistory(@Query() query: HistoryQuery) {
    return this.history.list(query);
  }
}
