import { notify } from '../../client/notify.ts';
import { API } from '../settings.ts';
import { expect, mailTo, test } from '../fixtures.ts';

/** Ce que fait une app : elle garde l'adresse et la clé dans ses variables d'environnement. */
function configure(variables: string) {
  for (const line of variables.trim().split('\n')) {
    const [name, value] = line.split('=');
    process.env[name] = value;
  }
}

test("de l'ajout d'une app à son premier message", async ({ dashboard: page, app }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Ajouter une app' }).click();
  await page.getByLabel('Identifiant').fill(app);
  await page.getByLabel("Nom de l'expéditeur").fill('Ma Boutique');
  await page.getByLabel("Adresse de l'expéditeur").fill('bonjour@boutique.fr');
  await page.getByRole('button', { name: "Créer l'app" }).click();
  const variables = await page.getByLabel('Variables à copier').innerText();
  expect(variables).toContain(`NOTIFY_URL=${API}`);

  await page.getByRole('link', { name: 'Écrire son premier message' }).click();
  await page.getByLabel('Événement').fill('order.shipped');
  await page.getByLabel('Objet').fill('Commande {{numero}} expédiée');
  await page.getByLabel('Contenu').fill('Bonjour **{{prenom}}**, votre colis est parti.');
  await page.getByRole('checkbox', { name: 'Envoyer à toute heure' }).check();
  // L'aperçu est l'email lui-même, avec les valeurs d'exemple.
  await page.getByLabel('prenom').fill('Léa');
  const preview = page.frameLocator('iframe');
  await expect(preview.locator('strong', { hasText: 'Léa' })).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(`/apps/${app}/messages/order.shipped`);

  configure(variables);
  const lea = `lea-${app}@exemple.fr`;
  const order = {
    userId: 'lea',
    email: lea,
    event: 'order.shipped',
    idempotencyKey: 'commande1:expédiée',
    data: { numero: 1042, prenom: 'Léa' },
  };
  await notify(order);
  await notify(order); // rejoué, il ne part pas deux fois
  const mail = await mailTo(lea);
  expect(mail.subject).toBe('Commande 1042 expédiée');
  expect(mail.html).toContain('<strong>Léa</strong>');
  expect(mail.text).toContain('Bonjour Léa, votre colis est parti.');

  await page.getByRole('link', { name: 'Journal' }).last().click();
  const rows = page.getByRole('table').getByRole('row').filter({ hasText: lea });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Envoyé');
});

test('un message se corrige, et sa version précédente se retrouve', async ({
  dashboard: page,
  admin,
  app,
}) => {
  await admin('POST', '/apps', { id: app, senderName: '', senderEmail: 'a@boutique.fr' });
  const write = (title: string) =>
    admin('PUT', `/apps/${app}/messages/promo`, {
      email: { title, body: 'Profitez-en.', format: 'text', button: null },
    });
  await write('Premier objet');
  await write('Second objet');

  await page.goto(`/apps/${app}/messages/promo`);
  await expect(page.getByLabel('Objet')).toHaveValue('Second objet');
  await page.getByRole('button', { name: /Reprendre/ }).last().click();
  await expect(page.getByLabel('Objet')).toHaveValue('Premier objet');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Objet')).toHaveValue('Premier objet');
});

test("une app suspendue garde ses messages jusqu'à la reprise", async ({
  dashboard: page,
  admin,
  app,
}) => {
  const { key } = await admin<{ key: string }>('POST', '/apps', {
    id: app,
    senderName: '',
    senderEmail: 'a@boutique.fr',
  });
  await admin('PUT', `/apps/${app}/messages/code`, {
    anytime: true,
    email: { title: 'Votre code', body: '{{code}}', format: 'text', button: null },
  });
  await page.goto(`/apps/${app}/settings`);
  await page.getByRole('button', { name: 'Suspendre les envois' }).click();
  await expect(page.getByText(/Envois suspendus le .* par admin@exemple.fr/)).toBeVisible();

  Object.assign(process.env, { NOTIFY_URL: API, NOTIFY_API_KEY: key });
  const max = `max-${app}@exemple.fr`;
  await notify({ userId: 'max', email: max, event: 'code', idempotencyKey: '1', data: { code: 7 } });
  await page.reload();
  await expect(page.getByText('1 message attend la reprise.')).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre les envois' }).click();
  await expect(page.getByText('Envois suspendus')).toBeHidden();
  expect((await mailTo(max)).subject).toBe('Votre code');
});
