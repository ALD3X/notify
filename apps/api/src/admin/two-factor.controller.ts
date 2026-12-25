import { Body, Controller, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthService } from './auth.service.js';
import { HistoryService } from './history.service.js';
import { Enrolling, Me, Needs, type Session, SessionGuard } from './session.js';
import { POLICIES, type Policy, TwoFactorService } from './two-factor.service.js';

export class StartTwoFactorDto {
  @IsOptional() @IsString() @MaxLength(200) current?: string;
}

export class CodeDto {
  @IsString() @MaxLength(20) code: string;
}

export class PolicyDto {
  @IsIn(POLICIES) policy: Policy;
}

const NAMES: Record<Policy, string> = {
  optional: 'Facultative',
  admins: 'Obligatoire pour les administrateurs',
  everyone: 'Obligatoire pour tous',
};

/** La double authentification : la sienne, et celle qu'un administrateur impose. */
@Controller('admin')
@UseGuards(SessionGuard)
@Needs('session')
export class TwoFactorController {
  constructor(
    private readonly auth: AuthService,
    private readonly twoFactor: TwoFactorService,
    private readonly history: HistoryService,
  ) {}

  /** Le mot de passe est demandé de nouveau, sauf à qui vient de le donner pour en arriver là. */
  @Post('account/two-factor/start')
  @Enrolling(true)
  @HttpCode(200)
  async start(@Me() me: Session, @Body() { current }: StartTwoFactorDto) {
    if (!me.mustEnroll) await this.auth.confirmPassword(me.email, current ?? '');
    return this.twoFactor.start(me.email);
  }

  @Post('account/two-factor/confirm')
  @Enrolling(true)
  @HttpCode(200)
  async confirm(@Me() me: Session, @Body() { code }: CodeDto) {
    const codes = await this.twoFactor.confirm(me.email, code);
    // Une session volée avant ce moment ne doit pas rester ouverte.
    await this.auth.closeOthers(me);
    await this.history.record(me.email, 'two-factor.on');
    return { codes };
  }

  @Post('account/two-factor/codes')
  @HttpCode(200)
  async codes(@Me() me: Session, @Body() { code }: CodeDto) {
    const codes = await this.twoFactor.renewCodes(me.email, code);
    await this.history.record(me.email, 'two-factor.codes');
    return { codes };
  }

  @Post('account/two-factor/remove')
  @HttpCode(204)
  async remove(@Me() me: Session, @Body() { code }: CodeDto) {
    await this.twoFactor.remove(me, code);
    await this.history.record(me.email, 'two-factor.off');
  }

  @Get('two-factor')
  @Needs('admin')
  async settings() {
    const [policy, progress] = await Promise.all([this.twoFactor.policy(), this.twoFactor.progress()]);
    return { policy, available: this.twoFactor.available, ...progress };
  }

  @Put('two-factor')
  @Needs('admin')
  @HttpCode(204)
  async setPolicy(@Me() me: Session, @Body() { policy }: PolicyDto) {
    await this.twoFactor.setPolicy(policy);
    await this.history.record(me.email, 'two-factor.policy', { detail: NAMES[policy] });
  }
}
