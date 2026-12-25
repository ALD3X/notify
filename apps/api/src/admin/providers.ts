import { AccountsService } from './accounts.service.js';
import { AccessChanges } from './accounts/changes.service.js';
import { RolesService } from './accounts/roles.service.js';
import { AppsService } from './apps.service.js';
import { AppDetails } from './apps/details.service.js';
import { AppSenders } from './apps/senders.service.js';
import { AuthService } from './auth.service.js';
import { InvitationsService } from './auth/invitations.service.js';
import { PasswordsService } from './auth/passwords.service.js';
import { CopyService } from './copy.service.js';
import { HistoryService } from './history.service.js';
import { LogService } from './log.service.js';
import { MessagesService } from './messages.service.js';
import { MessagePreviews } from './messages/preview.service.js';
import { MessageStore } from './messages/store.service.js';
import { MessageTrials } from './messages/trial.service.js';
import { SendingService } from './sending.service.js';
import { RelaunchService } from './sending/relaunch.service.js';
import { SessionGuard } from './session.js';
import { SsoService } from './sso.service.js';
import { SsoAccess } from './sso/access.service.js';
import { SsoClient } from './sso/client.service.js';
import { SsoGroups } from './sso/groups.service.js';
import { SsoLinks } from './sso/links.service.js';
import { SsoPeople } from './sso/people.service.js';
import { SsoSettings } from './sso/settings.service.js';
import { SsoTrial } from './sso/trial.service.js';
import { StatsService } from './stats.service.js';
import { StatsBreakdown } from './stats/breakdown.service.js';
import { StatsCurrent } from './stats/current.service.js';
import { StatsRhythm } from './stats/rhythm.service.js';
import { StatsTotals } from './stats/totals.service.js';

/** Ce que règle et montre le dashboard. */
export const adminProviders = [
  AccessChanges,
  AccountsService,
  AppDetails,
  AppSenders,
  AppsService,
  AuthService,
  CopyService,
  HistoryService,
  InvitationsService,
  LogService,
  MessagePreviews,
  MessageStore,
  MessageTrials,
  MessagesService,
  PasswordsService,
  RelaunchService,
  RolesService,
  SendingService,
  SessionGuard,
  SsoAccess,
  SsoClient,
  SsoGroups,
  SsoLinks,
  SsoPeople,
  SsoService,
  SsoSettings,
  SsoTrial,
  StatsBreakdown,
  StatsCurrent,
  StatsRhythm,
  StatsService,
  StatsTotals,
];
