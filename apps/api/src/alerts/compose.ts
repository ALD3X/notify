import { describe, lines, type Notice, tidy } from './describe.js';
import { escapeHtml } from './escape.js';
import type { Level } from './level.js';

const COLORS: Record<Level | 'resolved', string> = {
  log: '#435686',
  warn: '#8f6200',
  error: '#aa272b',
  critical: '#aa272b',
  resolved: '#437406',
};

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
