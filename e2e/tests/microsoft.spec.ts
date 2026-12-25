import { notify } from '../../client/notify.ts';
import { linkMicrosoft } from '../steps/link-microsoft.ts';
import { API } from '../settings.ts';
import { expect, expectReadable, mailTo, test } from '../fixtures.ts';

test("de l'inscription chez Microsoft à l'email écrit au nom d'une personne", async ({
  dashboard: page,
  admin,
  app,
}) => {
  await admin('DELETE', '/microsoft'); // s'il s'agit d'un nouvel essai de ce test
  const { key } = await admin<{ key: string }>('POST', '/apps', {
    id: app,
    senderName: 'Devis',
    senderEmail: 'no-reply@boutique.fr',
  });
  await admin('PUT', `/apps/${app}/messages/devis`, {
    anytime: true,
    email: { title: 'Votre devis {{numero}}', body: 'Le voici.', format: 'text', button: null },
  });

  const assistant = await linkMicrosoft(page);

  // L'app n'écrit que depuis les adresses qu'on lui ouvre.
  await assistant.getByRole('link', { name: `Ouvrir des adresses à ${app}` }).click();
  await expect(page).toHaveURL(`/apps/${app}/settings#microsoft`);
  Object.assign(process.env, { NOTIFY_URL: API, NOTIFY_API_KEY: key });
  const send = (id: string, from?: string) =>
    notify({
      userId: id,
      email: `${id}-${app}@exemple.fr`,
      from,
      event: 'devis',
      idempotencyKey: id,
      data: { numero: 12 },
    });
  await expect(send('refuse', 'lea@dvgroup.fr')).rejects.toThrow(/n'a pas le droit d'écrire/);
  const addresses = page.locator('#microsoft');
  await addresses.getByLabel('Adresses, une par ligne').fill('@dvgroup.fr');
  await addresses.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(addresses.getByText('Enregistré.')).toBeVisible();
  await expectReadable(page);

  await send('client', 'lea@dvgroup.fr');
  expect(await mailTo(`client-${app}@exemple.fr`)).toMatchObject({
    by: 'microsoft',
    from: 'lea@dvgroup.fr',
    subject: 'Votre devis 12',
  });

  // Son expéditeur habituel peut lui aussi être une boîte de l'entreprise.
  await page.getByRole('radio', { name: /Depuis une boîte Microsoft 365/ }).check();
  await page.getByLabel("Adresse de l'expéditeur").fill('devis@dvgroup.fr');
  await page.getByRole('button', { name: 'Enregistrer' }).first().click();
  await expect(page.getByText('Enregistré.').first()).toBeVisible();
  await send('habitue');
  expect(await mailTo(`habitue-${app}@exemple.fr`)).toMatchObject({
    by: 'microsoft',
    from: 'Devis <devis@dvgroup.fr>',
  });

  await page.goto(`/apps/${app}/log`);
  const row = page.getByRole('table').getByRole('row').filter({ hasText: 'lea@dvgroup.fr' });
  await expect(row).toContainText('par Microsoft 365');
  await page.goto('/admin/microsoft');
  await expect(page.getByRole('row').filter({ hasText: app })).toContainText('devis@dvgroup.fr');
  await expectReadable(page);
});
