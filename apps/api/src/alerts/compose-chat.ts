import { escapes } from './escape.js';
import { describe, type Notice, tidy } from './describe.js';
import type { Level } from './level.js';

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
