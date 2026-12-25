import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, mailsTo, settled } from '../service.mjs';
import { dress, mail, png, STYLE, TEXT, write } from './setup.mjs';

test("un email en texte simple part habillé, avec le logo et l'adresse de réponse", async () => {
  // Le bouton a besoin d'une page, et une page a besoin de son site.
  const alone = await write('habille', { email: TEXT });
  assert.deepEqual([alone.status, alone.body.message], [400, 'Le bouton a besoin d’une page à ouvrir.']);
  const lost = await write('habille', { email: TEXT, link: '/colis/{{num}}' });
  assert.deepEqual([lost.status, lost.body.link], [400, '/apps/app1/settings/style']);

  const logo = png(400, 100);
  assert.equal((await dress({ logo })).status, 204);
  assert.equal((await write('habille', { email: TEXT, link: '/colis/{{num}}' })).status, 204);
  const saved = (await admin('GET', '/apps/app1')).body;
  assert.deepEqual(saved.messages.find((m) => m.event === 'habille').email, TEXT);
  assert.deepEqual(
    { ...saved.style, logo: Boolean(saved.style.logo) },
    { color: '#aa272b', footer: 'DVGroup', siteUrl: 'https://boutique.fr', replyTo: 'aide@boutique.fr', logo: true },
  );

  const data = { num: 7, nom: '<Léa>' };
  await mail('habit', { event: 'habille', data });
  await settled('habit');
  const [sent] = mailsTo('habit@exemple.fr');
  assert.deepEqual(sent.reply_to, { email: 'aide@boutique.fr' });
  assert.equal(sent.subject, 'Colis 7');
  assert.deepEqual(sent.content.map((c) => c.type), ['text/plain', 'text/html']);
  const [text, html] = sent.content.map((c) => c.value);
  assert.equal(text, 'Bonjour <Léa>\n\nSuivre : https://boutique.fr/colis/7\n\n--\nDVGroup');
  assert.match(html, /<strong>&lt;Léa&gt;<\/strong>/);
  assert.match(html, /<img src="cid:logo" alt="app1" width="200" height="50"/);
  assert.deepEqual(sent.attachments, [
    { content: logo, type: 'image/png', filename: 'logo.png', disposition: 'inline', content_id: 'logo' },
  ]);

  // L'aperçu montre exactement ce qui part, à l'image près.
  const preview = await admin('POST', '/apps/app1/preview', { email: TEXT, link: '/colis/{{num}}', data });
  assert.equal(preview.status, 200);
  assert.deepEqual([preview.body.email.title, preview.body.email.text, preview.body.push], ['Colis 7', text, null]);
  assert.equal(preview.body.email.html, html.replace('cid:logo', `data:image/png;base64,${logo}`));
});

test('un nouveau logo remplace tout de suite l’ancien', async () => {
  const last = async (userId) => {
    await mail(userId, { event: 'habille', data: { num: 1, nom: 'x' } });
    await settled(userId);
    return mailsTo(`${userId}@exemple.fr`)[0];
  };
  await dress({ color: '#112233' }); // sans logo dans l'appel : il ne change pas
  assert.equal((await last('logo1')).attachments.length, 1);
  const logo = png(60, 60);
  await dress({ logo });
  assert.equal((await last('logo2')).attachments[0].content, logo);
  await dress({ logo: null });
  const bare = await last('logo3');
  assert.equal(bare.attachments, undefined);
  assert.match(bare.content[1].value, />app1<\/strong>/);
});

test("l'aperçu montre un habillage avant de l'enregistrer", async () => {
  const preview = async (style) =>
    (await admin('POST', '/apps/app1/preview', { email: TEXT, style: { ...STYLE, ...style } })).body;
  const logo = png(100, 50);
  const { email } = await preview({ color: '#00ff00', logo });
  assert.match(email.html, /border-top:4px solid #00ff00/);
  assert.ok(email.html.includes(`data:image/png;base64,${logo}`));
  assert.doesNotMatch((await preview({ logo: null })).email.html, /<img/);
  assert.equal((await admin('GET', '/apps/app1')).body.style.color, '#aa272b', 'rien ne s’enregistre');

  // Un message à moitié écrit s'affiche quand même.
  const draft = await admin('POST', '/apps/app1/preview', {
    email: { title: '', body: '' },
    push: { title: '{{a}}', body: '' },
    link: '/x/{{a}}',
    data: { a: 'é' },
  });
  assert.deepEqual(draft.body.push, { title: 'é', body: '', link: '/x/%C3%A9' });
  assert.equal(draft.body.inbox, null);
  assert.equal(draft.body.email.html, '');
});
