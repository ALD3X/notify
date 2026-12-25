import { refreshBell } from './bell.js';
import { register } from './browser-push.js';
import { element } from './element.js';

const list = document.querySelector('ol');

const format = (result) =>
  typeof result === 'string' ? result : JSON.stringify(result, null, 2);

/** Fait agir le serveur de la boutique. Renvoie l'appel qu'il a fait et sa réponse. */
const ask = (action, form) =>
  fetch(`/${action}`, {
    method: 'POST',
    body: JSON.stringify({
      email: document.querySelector('#email').value,
      from: document.querySelector('#from').value,
      ...form,
    }),
  })
    .then((res) => res.json())
    .catch(() => ({ error: "L'app de démo ne répond plus." }));

/** Le bouton est bloqué le temps du travail, puis le résultat s'affiche. */
function onClick(button, work) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    show(button, await work().catch((e) => ({ error: e.message })));
    button.disabled = false;
    refreshBell();
  });
}

function show(button, answer) {
  document.querySelector('.empty')?.remove();
  const title = element('p', '', button.querySelector('b').textContent);
  title.append(element('time', '', new Date().toLocaleTimeString('fr-FR')));
  const item = document.createElement('li');
  item.append(title);
  if (answer.code) item.append(element('pre', 'code', answer.code));
  item.append(
    answer.error
      ? element('pre', 'error', answer.error)
      : element('pre', 'result', format(answer.result)),
  );
  if (/^https?:/.test(answer.result)) {
    const link = element('a', '', 'Ouvrir cette page');
    link.href = answer.result;
    item.append(link);
  }
  list.prepend(item);
}

for (const button of document.querySelectorAll('[data-action]')) {
  onClick(button, () => ask(button.dataset.action));
}

onClick(document.querySelector('#browser'), async () => {
  const answer = await ask('config');
  if (answer.error) return answer;
  return ask('browser', { fid: await register(answer.result) });
});
