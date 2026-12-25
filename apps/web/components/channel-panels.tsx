import { formatDuration, plural } from '@/lib/format';
import type { Stats } from '@/lib/types';
import { BarList } from '@/components/bar-list';
import { sentOf, untrackedOf } from '@/components/rates';
import { Panel } from '@/components/page';

const DELAYS = ['Moins de 1 s', 'De 1 à 5 s', 'De 5 à 30 s', 'De 30 s à 5 min', 'Plus de 5 min'];

/** Le parcours des emails, celui des push, et le temps que met un message à partir. */
export function ChannelPanels({ totals, tracking, devices, delays }: Stats) {
  const t = totals;
  const email = t?.email ?? 0;
  const pushes = (t?.push ?? 0) + (t?.skipped ?? 0);

  return (
    <div className="panels">
      <Panel title="Emails">
        <BarList
          color="email"
          whole={email}
          items={[
            { label: 'Partis', value: email },
            // Sans ces deux-là, tout vient de SendGrid : inutile de le dire.
            ...(t?.microsoft ? [{ label: 'Par Microsoft 365', value: t.microsoft }] : []),
            ...(t?.backup ? [{ label: 'Par le secours', value: t.backup }] : []),
            ...(tracking && t
              ? [
                  { label: 'Livrés', value: t.delivered },
                  // Sans suivi des ouvertures dans SendGrid, afficher zéro serait faux.
                  ...(t.opened ? [{ label: 'Ouverts', value: t.opened }] : []),
                  ...(t.clicked ? [{ label: 'Cliqués', value: t.clicked }] : []),
                  { label: 'Rejetés', value: t.rejected },
                  {
                    label: 'Sans nouvelles',
                    value: Math.max(0, email - untrackedOf(t) - t.delivered - t.rejected),
                  },
                  { label: 'Signalés comme spam', value: t.complained },
                ]
              : []),
          ]}
        />
        {tracking && t && untrackedOf(t) > 0 && (
          <p className="hint">
            Seul SendGrid dit si un email est livré ou ouvert. Un email parti de Microsoft 365 et
            rejeté revient dans la boîte qui l&apos;a envoyé.
          </p>
        )}
        {!tracking && (
          <p className="hint">
            Pour voir les emails livrés, ouverts et rejetés, branchez le webhook de SendGrid,
            comme expliqué dans le README.
          </p>
        )}
      </Panel>

      <Panel title="Push">
        <BarList
          color="push"
          whole={pushes}
          items={[
            { label: 'Demandés', value: pushes },
            { label: 'Envoyés', value: t?.push ?? 0 },
            { label: 'Sans appareil', value: t?.skipped ?? 0 },
          ]}
        />
        <p className="hint">
          {plural(devices.total, 'appareil enregistré', 'appareils enregistrés')} pour{' '}
          {plural(devices.users, 'utilisateur', 'utilisateurs')}.
        </p>
      </Panel>

      {t && t.inbox > 0 && (
        <Panel title="Cloche">
          <BarList
            color="inbox"
            whole={t.inbox}
            items={[
              { label: 'Affichés', value: t.inbox },
              { label: 'Lus', value: t.read },
            ]}
          />
          <p className="hint">Affichés dans l&apos;app. Ils ne comptent pas dans les envois.</p>
        </Panel>
      )}

      <Panel title="Délai avant l'envoi">
        <BarList
          color="neutral"
          whole={sentOf(t)}
          items={DELAYS.map((label, i) => ({ label, value: delays[i] }))}
        />
        {t?.p95 != null && (
          <p className="hint">
            Médiane {formatDuration(t.median)}, 95 % en moins de {formatDuration(t.p95)}.
          </p>
        )}
      </Panel>
    </div>
  );
}
