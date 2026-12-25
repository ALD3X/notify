import { element } from './element.js';

const bell = document.querySelector('.bell > button');
const panel = document.querySelector('#bell-panel');

/** Lit la cloche. En POST, tout ce qu'elle contient est lu. */
export async function refreshBell(method = 'GET') {
  const inbox = await fetch('/inbox', { method }).then((res) => res.json()).catch(() => null);
  if (!inbox) return;
  bell.textContent = inbox.unread ? `Notifications (${inbox.unread})` : 'Notifications';
  panel.querySelector('p').hidden = inbox.items.length > 0;
  if (method === 'POST') return; // les nouveaux restent en avant tant qu'elle est ouverte
  panel.querySelector('ul').replaceChildren(
    ...inbox.items.map(({ title, body, link, read }) => {
      const line = document.createElement('li');
      const page = element('a', read ? '' : 'new', '');
      if (link) page.href = link;
      page.append(element('b', '', title), element('span', '', body));
      line.append(page);
      return line;
    }),
  );
}

bell.addEventListener('click', async () => {
  panel.hidden = !panel.hidden;
  bell.setAttribute('aria-expanded', String(!panel.hidden));
  await refreshBell();
  if (!panel.hidden) await refreshBell('POST');
});
refreshBell();
setInterval(() => panel.hidden && !document.hidden && refreshBell(), 10_000);
