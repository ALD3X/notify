import { channelName } from '@/lib/format';
import { formatExact } from '@/lib/format-date';
import type { Send } from '@/lib/types';
import { ResendOne, SendNow } from '@/components/resend';
import { describe } from '@/components/send-detail';
import { Table } from '@/components/table';

interface Props {
  sends: Send[];
  timezone: string;
  label: string;
  withApp?: boolean;
  /** Les apps dont la personne peut renvoyer les échecs. */
  writable?: string[];
}

export function SendTable({ sends, timezone, label, withApp, writable = [] }: Props) {
  return (
    <Table label={label} className="dense sends">
      <thead>
        <tr>
          <th>Date</th>
          {withApp && <th>App</th>}
          <th>Événement</th>
          <th>Canal</th>
          <th>Utilisateur</th>
          <th>État</th>
          <th>Détail</th>
        </tr>
      </thead>
      <tbody>
        {sends.map((s) => {
          const { label: state, badge, detail } = describe(s, timezone);
          return (
            <tr key={s.id}>
              <td className="nowrap">{formatExact(s.createdAt, timezone)}</td>
              {withApp && <td>{s.app}</td>}
              <td>{s.event}</td>
              <td>{channelName[s.channel]}</td>
              <td>
                {s.userId}
                {s.recipient && <small>{s.recipient}</small>}
                {s.sender && <small>de&nbsp;{s.sender}</small>}
              </td>
              <td>
                <span className={badge}>{state}</span>
              </td>
              <td className="reason">
                {detail}
                {s.files && <small>{s.files.join(', ')}</small>}
                {s.resendable && writable.includes(s.app) && <ResendOne app={s.app} id={s.id} />}
                {s.planned && writable.includes(s.app) && <SendNow app={s.app} id={s.id} />}
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
