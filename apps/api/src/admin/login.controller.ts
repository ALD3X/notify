import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthService } from './auth.service.js';

export class LoginDto {
  @IsEmail() @MaxLength(254) email: string;
  @IsString() @MaxLength(200) password: string;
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

/** Les seules routes de /admin ouvertes sans session. */
@Controller('admin')
export class LoginController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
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
