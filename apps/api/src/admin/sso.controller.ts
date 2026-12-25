import { Body, Controller, Delete, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AlertsService } from '../alerts/alerts.service.js';
import { HistoryService } from './history.service.js';
import { FinishDto, StartDto } from './login.controller.js';
import { Me, Needs, type Session, SessionGuard } from './session.js';
import { type SsoGroup, SsoService } from './sso.service.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const DATE = { message: "Indiquez la date d'expiration du secret." };

export class SsoDto {
  @IsString() @MaxLength(500, { message: 'Cette adresse est trop longue.' })
  issuer: string;

  @Matches(/^\S{1,300}$/, { message: "Copiez l'identifiant du client, sans espace." })
  clientId: string;

  @IsOptional() @IsString() @MaxLength(500, { message: 'Ce secret est trop long.' })
  secret?: string;

  @IsOptional() @IsString() @MaxLength(40, { message: 'Ce nom dépasse 40 caractères.' })
  name?: string;

  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, DATE) @IsISO8601({ strict: true }, DATE)
  expiresOn?: string;
}

export class RequiredDto {
  @IsBoolean() required: boolean;
}

export class SsoGroupDto implements SsoGroup {
  @Matches(/^\S(.{0,198}\S)?$/u, { message: "Copiez l'identifiant du groupe." })
  group: string;

  @MaxLength(60, { message: 'Le nom du groupe fait 60 caractères au plus.' })
  @Matches(/\S/, { message: 'Donnez un nom au groupe.' })
  name: string;

  @IsUUID(undefined, { message: 'Choisissez un rôle.' })
  role: string;
}

export class SsoGroupsDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SsoGroupDto)
  groups: SsoGroupDto[];
}

/** Les réglages de la connexion avec le compte de l'entreprise. Elle-même est dans LoginController. */
@Controller('admin/sso')
@UseGuards(SessionGuard)
@Needs('admin')
export class SsoController {
  constructor(
    private readonly sso: SsoService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {}

  @Get()
  async get(@Me() { email, password }: Session) {
    const [links, linked, withoutPassword, groups] = await Promise.all([
      this.sso.links(),
      this.sso.linked(email),
      this.sso.withoutPassword(),
      this.sso.groups(),
    ]);
    return { ...links, canSave: this.sso.canSave, me: { linked, password }, withoutPassword, groups };
  }

  @Put()
  @HttpCode(204)
  async save(@Me() me: Session, @Body() dto: SsoDto) {
    const applied = await this.sso.save(dto, me.email);
    if (applied) await this.alerts.fixed(null, ['sso-key'], me.email);
    await this.history.record(me.email, 'sso.save', { target: dto.issuer });
  }

  @Delete('draft')
  @HttpCode(204)
  async discard(@Me() me: Session) {
    if (await this.sso.discard()) await this.history.record(me.email, 'sso.discard');
  }

  @Post('trial/start')
  @HttpCode(200)
  startTrial(@Body() { redirectUri }: StartDto) {
    return this.sso.startTrial(redirectUri);
  }

  @Post('trial/finish')
  @HttpCode(200)
  async finishTrial(@Me() me: Session, @Body() { callback, flow }: FinishDto) {
    const result = await this.sso.finishTrial(callback, flow, me);
    const { sso } = await this.sso.options();
    await this.history.record(me.email, 'sso.open', { target: sso ?? undefined });
    return result;
  }

  @Put('required')
  @HttpCode(204)
  async require(@Me() me: Session, @Body() { required }: RequiredDto) {
    await this.sso.require(required, me);
    await this.history.record(me.email, required ? 'sso.required' : 'sso.optional');
  }

  @Put('groups')
  @HttpCode(204)
  async saveGroups(@Me() me: Session, @Body() { groups }: SsoGroupsDto) {
    await this.sso.saveGroups(groups);
    const detail = groups.map(({ name }) => name).join(', ').slice(0, 500) || 'aucun';
    await this.history.record(me.email, 'sso.groups', { detail });
  }

  @Delete()
  @HttpCode(204)
  async remove(@Me() me: Session) {
    const removed = await this.sso.remove(me);
    await this.alerts.fixed(null, ['sso', 'sso-key'], me.email);
    if (removed) await this.history.record(me.email, 'sso.remove');
  }
}
