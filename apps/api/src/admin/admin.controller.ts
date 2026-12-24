import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { type AdminRequest, AuthService, SessionGuard } from './auth.service.js';
import { type LogFilter, LogService, STATES } from './log.service.js';
import { PeriodQuery } from './period.js';
import { StatsService } from './stats.service.js';

export class LoginDto {
  @IsEmail() @MaxLength(254) email: string;
  @IsString() @MaxLength(200) password: string;
}

export class StatsQuery extends PeriodQuery {
  @IsOptional() @IsString() app?: string;
}

export class LogQuery extends PeriodQuery implements LogFilter {
  @IsOptional() @IsString() app?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsIn(['email', 'push']) channel?: string;
  @IsOptional() @IsIn(STATES) state?: LogFilter['state'];
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsUUID() before?: string;
}

/** Appelé par le dashboard uniquement. N'expose pas /admin sur internet. */
@Controller('admin')
export class AdminController {
  constructor(
    private readonly auth: AuthService,
    private readonly stats: StatsService,
    private readonly log: LogService,
  ) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  logout(@Req() req: AdminRequest) {
    return this.auth.logout(req.session.token);
  }

  @Get('session')
  @UseGuards(SessionGuard)
  session(@Req() req: AdminRequest) {
    return { email: req.session.email };
  }

  @Get('stats')
  @UseGuards(SessionGuard)
  getStats(@Query() query: StatsQuery) {
    return this.stats.get(query, query.app);
  }

  @Get('notifications')
  @UseGuards(SessionGuard)
  getLog(@Query() query: LogQuery) {
    return this.log.list(query);
  }
}
