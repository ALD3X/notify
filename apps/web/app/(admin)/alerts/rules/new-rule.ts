import type { AlertRuleInput } from '@/lib/types';

/** Une règle que personne n'a encore remplie. */
export const NEW_RULE: AlertRuleInput = {
  name: '',
  active: true,
  level: 'error',
  everywhere: true,
  service: false,
  apps: [],
  afterMinutes: 0,
  repeatMinutes: null,
  roles: [],
  users: [],
  byEmail: true,
  byPush: true,
  channels: [],
};
