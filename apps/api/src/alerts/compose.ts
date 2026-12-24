import { type Level, LEVELS, levelName } from './level.js';

export type Kind = 'opened' | 'raised' | 'reminder' | 'resolved';

/** Une alerte à annoncer. */
export interface Notice {
  id: string;
  kind: Kind;
  /** null : le service lui-même. */
  app: string | null;
  level: Level;
  title: string;
  detail: string;
  count: number;
  openedAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

const MAX_LISTED = 10; // une panne générale ne fait pas un message interminable

const SERVICE = 'Service de notifications';
const where = ({ app }: Notice) => app ?? SERVICE;

const state: Record<Kind, (n: Notice) => string> = {
  opened: (n) => levelName[n.level],
  raised: (n) => `Aggravée, ${levelName[n.level].toLowerCase()}`,
  reminder: (n) => `Toujours en cours, ${levelName[n.level].toLowerCase()}`,
  resolved: () => 'Résolue',
};

function duration(from: Date, to: Date): string {
  const minutes = Math.round((to.getTime() - from.getTime()) / 60_000);
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1_440)} jours`;
}

/** Ce qui s'ajoute à la description : depuis quand, combien de fois, et par qui c'est fini. */
function context(n: Notice, now: Date): string {
  if (n.kind === 'resolved') {
    const end = `Terminée au bout de ${duration(n.openedAt, n.resolvedAt ?? now)}`;
    return n.resolvedBy ? `${end}, par ${n.resolvedBy}.` : `${end}.`;
  }
  const times = n.count > 1 ? `Signalée ${n.count} fois. ` : '';
  return n.kind === 'opened' ? times.trim() : `${times}En cours depuis ${duration(n.openedAt, now)}.`;
}

/** Une seule ligne par alerte, la plus récente, les plus graves d'abord. */
function tidy(notices: Notice[]): Notice[] {
  const last = [...new Map(notices.map((n) => [n.id, n])).values()];
  const rank = (n: Notice) => (n.kind === 'resolved' ? -1 : LEVELS.indexOf(n.level));
  return last.sort((a, b) => rank(b) - rank(a));
}

/** Tout ce dont les différents formats ont besoin. */
function describe(input: Notice[], dashboardUrl: string | null, now: Date) {
  const notices = tidy(input);
  const items = notices.slice(0, MAX_LISTED).map((n) => ({
    level: n.kind === 'resolved' ? null : n.level,
    label: `${state[n.kind](n)}, ${where(n)}`,
    title: n.title,
    text: [n.detail, context(n, now)].filter(Boolean).join('\n'),
    url: dashboardUrl && `${dashboardUrl}/alerts/${n.id}`,
  }));
  const [first] = notices;
  const apps = [...new Set(notices.map(where))];
  return {
    items,
    more: notices.length - items.length,
    subject:
      notices.length === 1
        ? `[${state[first.kind](first)}] ${where(first)} : ${first.title}`
        : `[${state[first.kind](first)}] ${notices.length} alertes : ${apps.slice(0, 3).join(', ')}${apps.length > 3 ? '…' : ''}`,
  };
}

const COLORS: Record<Level | 'resolved', string> = {
  log: '#435686',
  warn: '#8f6200',
  error: '#aa272b',
  critical: '#aa272b',
  resolved: '#437406',
};

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => escapes[c]);
const lines = (text: string) => escapeHtml(text).replaceAll('\n', '<br>');

export function toEmail(notices: Notice[], dashboardUrl: string | null, now = new Date()) {
  const { subject, items, more } = describe(notices, dashboardUrl, now);
  const html = items.map(
    ({ level, label, title, text, url }) => `
<div style="margin:0 0 16px;padding:4px 0 4px 16px;border-left:4px solid ${COLORS[level ?? 'resolved']}">
  <p style="margin:0;font-size:13px;font-weight:600;color:${COLORS[level ?? 'resolved']}">${escapeHtml(label)}</p>
  <p style="margin:4px 0;font-size:17px;font-weight:600">${escapeHtml(title)}</p>
  <p style="margin:0;color:#435686">${lines(text)}</p>
  ${url ? `<p style="margin:8px 0 0"><a href="${escapeHtml(url)}" style="color:#17223e">Ouvrir dans le dashboard</a></p>` : ''}
</div>`,
  );
  if (more) html.push(`<p style="color:#435686">Et ${more} de plus dans le dashboard.</p>`);
  return {
    subject,
    html: `<div style="max-width:600px;font:15px/1.5 Arial,sans-serif;color:#17223e">${html.join('')}</div>`,
    text: [
      ...items.map((i) => [i.label, i.title, i.text, i.url].filter(Boolean).join('\n')),
      ...(more ? [`Et ${more} de plus dans le dashboard.`] : []),
    ].join('\n\n'),
  };
}

export function toPush(notices: Notice[], dashboardUrl: string | null, now = new Date()) {
  const { subject, items } = describe(notices, dashboardUrl, now);
  const [first] = items;
  const alone = items.length === 1;
  return {
    title: alone ? first.label : subject,
    body: (alone ? [first.title, first.text].join('\n') : items.map((i) => i.title).join('\n')).slice(0, 500),
    // Un nouveau message sur la même alerte remplace le précédent.
    tag: alone ? tidy(notices)[0].id : 'alertes',
    path: alone ? `/alerts/${tidy(notices)[0].id}` : '/alerts',
  };
}

/** Slack, et ce qui comprend son format : Mattermost, Rocket.Chat, Discord. */
export function toSlack(notices: Notice[], dashboardUrl: string | null, now = new Date()) {
  const { items, more } = describe(notices, dashboardUrl, now);
  const escape = (text: string) => text.replace(/[&<>]/g, (c) => escapes[c]);
  const blocks = items.map(({ label, title, text, url }) =>
    [
      `*${escape(label)}*`,
      url ? `<${url}|${escape(title)}>` : escape(title),
      escape(text),
    ]
      .filter(Boolean)
      .join('\n'),
  );
  if (more) blocks.push(`Et ${more} de plus.`);
  return { text: blocks.join('\n\n') };
}

const TEAMS_COLORS: Record<Level | 'resolved', string> = {
  log: 'Accent',
  warn: 'Warning',
  error: 'Attention',
  critical: 'Attention',
  resolved: 'Good',
};

/** Une carte adaptative, le format des webhooks de l'app Workflows de Teams. */
export function toTeams(notices: Notice[], dashboardUrl: string | null, now = new Date()) {
  const { subject, items, more } = describe(notices, dashboardUrl, now);
  const block = (text: string, style = {}) => ({ type: 'TextBlock', text, wrap: true, ...style });
  return {
    type: 'message',
    summary: subject,
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          msteams: { width: 'Full' },
          body: [
            ...items.map(({ level, label, title, text }, i) => ({
              type: 'Container',
              separator: i > 0,
              items: [
                block(label, { color: TEAMS_COLORS[level ?? 'resolved'], weight: 'Bolder' }),
                block(title, { size: 'Medium', weight: 'Bolder', spacing: 'None' }),
                // Une ligne vide sépare deux paragraphes dans une carte.
                ...(text ? [block(text.replaceAll('\n', '\n\n'), { spacing: 'Small' })] : []),
              ],
            })),
            ...(more ? [block(`Et ${more} de plus.`)] : []),
          ],
          actions: dashboardUrl
            ? [
                {
                  type: 'Action.OpenUrl',
                  title: 'Ouvrir dans le dashboard',
                  url: items.length === 1 ? items[0].url : `${dashboardUrl}/alerts`,
                },
              ]
            : [],
        },
      },
    ],
  };
}

/** Le format libre, pour brancher un autre outil. Tout y est, sans mise en forme. */
export function toWebhook(notices: Notice[], dashboardUrl: string | null) {
  return {
    alerts: tidy(notices).map(({ kind, ...alert }) => ({
      ...alert,
      event: kind,
      url: dashboardUrl && `${dashboardUrl}/alerts/${alert.id}`,
    })),
  };
}
