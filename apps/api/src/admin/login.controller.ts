import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsNotEmptyObject,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AuthService } from './auth.service.js';
import { type Flow, SsoService } from './sso.service.js';

export class LoginDto {
  @IsEmail() @MaxLength(254) email: string;
  @IsString() @MaxLength(200) password: string;
}

export class LoginCodeDto {
  @IsString() @MaxLength(100) challenge: string;
  @IsString() @MaxLength(20) code: string;
}

export class InvitationDto {
  @IsString() @MaxLength(100) token: string;
}

/** Un mot de passe choisi par la personne. La limite d'essais protège les plus courts. */
export class NewPasswordDto {
  @IsString()
  @MinLength(12, { message: 'Choisissez un mot de passe de 12 caractères au moins.' })
  @MaxLength(200, { message: 'Ce mot de passe dépasse 200 caractères.' })
  password: string;
}

export class AcceptInvitationDto extends NewPasswordDto {
  @IsString() @MaxLength(100) token: string;
}

const URL_OPTIONS = { require_tld: false, protocols: ['http', 'https'], require_protocol: true };

export class StartDto {
  @IsUrl(URL_OPTIONS) redirectUri: string;
}

export class FlowDto implements Flow {
  @IsString() state: string;
  @IsString() nonce: string;
  @IsString() verifier: string;
}

export class FinishDto {
  @IsString() @MaxLength(10_000) callback: string;
  @IsNotEmptyObject() @ValidateNested() @Type(() => FlowDto) flow: FlowDto;
}

/** Les seules routes de /admin ouvertes sans session. */
@Controller('admin')
export class LoginController {
  constructor(
    private readonly auth: AuthService,
    private readonly sso: SsoService,
  ) {}

  @Get('login')
  options() {
    return this.sso.options();
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Post('login/code')
  @HttpCode(200)
  loginWithCode(@Body() { challenge, code }: LoginCodeDto) {
    return this.auth.loginWithCode(challenge, code);
  }

  @Post('sso/start')
  @HttpCode(200)
  startSso(@Body() { redirectUri }: StartDto) {
    return this.sso.start(redirectUri);
  }

  @Post('sso/finish')
  @HttpCode(200)
  finishSso(@Body() { callback, flow }: FinishDto) {
    return this.sso.finish(callback, flow);
  }

  /** En POST pour que le jeton ne finisse pas dans les logs d'accès. */
  @Post('invitation')
  @HttpCode(200)
  invitation(@Body() dto: InvitationDto) {
    return this.auth.invitation(dto.token);
  }

  @Post('invitation/accept')
  @HttpCode(200)
  accept(@Body() dto: AcceptInvitationDto) {
    return this.auth.acceptInvitation(dto.token, dto.password);
  }
}
