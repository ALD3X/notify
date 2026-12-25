import type { Channel } from './notify/notification.js';

/** Un message qu'une personne peut refuser, et ce qu'elle a choisi. */
export interface Preference {
  event: string;
  label: string;
  /** true : elle le reçoit. Un canal absent n'est pas utilisé par ce message. */
  channels: Partial<Record<Channel, boolean>>;
}

export interface Choice {
  event: string;
  channel: Channel;
  accepted: boolean;
}

/** À qui est un lien, et de quel message il vient. */
export interface Owner {
  app: string;
  userId: string;
  event: string | null;
}

/** SQL : la personne $user a refusé ce message (alias m) par ce canal. */
export const refused = (user: string, channel: string) => `(m.label IS NOT NULL AND EXISTS (
  SELECT FROM opt_outs o WHERE o.app_id = m.app_id AND o.user_id = ${user}
    AND o.event = m.event AND o.channel = ${channel}))`;
