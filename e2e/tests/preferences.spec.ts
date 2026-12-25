import { notify } from '../../client/notify.ts';
import { API } from '../settings.ts';
import { expect, mailTo, test } from '../fixtures.ts';

test("se désinscrire depuis un email, sans connexion ni JavaScript", async ({ admin, app, browser }) => {
  const { key } = await admin<{ key: string }>('POST', '/apps', {
    id: app,
    senderName: 'Ma Boutique',
    senderEmail: 'a@boutique.fr',
  });
  await admin('PUT', `/apps/${app}/messages/promo`, {
    anytime: true,
    label: 'Promotions',
    email: { title: 'Soldes', body: 'Tout à -20 %.', format: 'text', button: null },
  });
  Object.assign(process.env, { NOTIFY_URL: API, NOTIFY_API_KEY: key });
  const email = `ana-${app}@exemple.fr`;
  const promo = (n: number) =>
    notify({ userId: 'ana', email, event: 'promo', idempotencyKey: `promo${n}` });
  await promo(1);
  const [link] = (await mailTo(email)).text.match(/http\S+\/preferences\/\S+/)!;

  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByText('Ma Boutique')).toBeVisible();
  await page.getByRole('button', { name: 'Ne plus recevoir « Promotions » par email' }).click();
  await expect(page.getByRole('status')).toHaveText('Vos choix sont enregistrés.');
  await expect(page.getByRole('checkbox', { name: 'Par email' })).not.toBeChecked();
  expect(await promo(2)).toMatchObject([{ channel: 'email', status: 'refused' }]);

  await page.getByRole('checkbox', { name: 'Par email' }).check();
  await page.getByRole('button', { name: 'Enregistrer mes choix' }).click();
  await expect(page.getByRole('checkbox', { name: 'Par email' })).toBeChecked();
  expect(await promo(3)).toMatchObject([{ channel: 'email', status: 'queued' }]);
  await context.close();
});
