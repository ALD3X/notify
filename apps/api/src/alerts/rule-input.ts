import { BadRequestException } from '@nestjs/common';
import type { Level } from './level.js';

export interface RuleInput {
  name: string;
  active: boolean;
  /** À partir de ce niveau. */
  level: Level;
  /** Toutes les apps et le service lui-même. Sinon, ceux qui suivent. */
  everywhere: boolean;
  service: boolean;
  apps: string[];
  /** Attend ce délai, au cas où quelqu'un prenne l'alerte en charge. */
  afterMinutes: number;
  /** Puis relance à ce rythme, tant que personne ne l'a fait. */
  repeatMinutes: number | null;
  roles: string[];
  users: string[];
  byEmail: boolean;
  byPush: boolean;
  channels: string[];
}

export interface Rule extends RuleInput {
  id: string;
}

export const values = (r: RuleInput) => [
  r.name,
  r.active,
  r.level,
  r.everywhere,
  r.everywhere || r.service,
  r.afterMinutes,
  r.repeatMinutes,
  r.byEmail,
  r.byPush,
];

/** Une règle qui ne préviendrait jamais personne est une erreur de saisie. */
export function check(rule: RuleInput) {
  if (!rule.everywhere && !rule.service && !rule.apps.length) {
    throw new BadRequestException('Choisissez les apps que cette règle surveille.');
  }
  const people = rule.roles.length + rule.users.length;
  if (!people && !rule.channels.length) {
    throw new BadRequestException('Choisissez qui prévenir : des personnes, ou un salon.');
  }
  if (people && !rule.byEmail && !rule.byPush) {
    throw new BadRequestException('Choisissez comment prévenir ces personnes : email ou push.');
  }
}
