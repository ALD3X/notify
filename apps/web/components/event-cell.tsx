import type { ReactNode } from 'react';
import { channelName } from '@/lib/format';
import type { Channel } from '@/lib/types';

interface Props {
  channel: Channel;
  /** Affichée quand la liste mélange plusieurs apps. */
  app?: string;
  children: ReactNode;
}

/** Un événement, avec son canal et son app dessous : les chiffres gardent la place. */
export function EventCell({ channel, app, children }: Props) {
  return (
    <td>
      {children}
      <small className={`key-${channel}`}>
        {channelName[channel]}
        {app && `, ${app}`}
      </small>
    </td>
  );
}
