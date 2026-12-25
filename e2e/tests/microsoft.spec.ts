import { notify } from '../../client/notify.ts';
import { CLIENT_ID, SECRET, TENANT } from '../../apps/api/test/microsoft.mjs';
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

  await page.goto('/admin/microsoft');
  await page.getByRole('button', { name: 'Relier Microsoft 365' }).click();
  const assistant = page.getByRole('dialog', { name: 'Relier Microsoft 365' });
  const next = (name: string) => assistant.getByRole('button', { name, exact: true }).click();
  await assistant.getByLabel("ID d'application (client)").fill(CLIENT_ID);
  await assistant.getByLabel("ID de l'annuaire (locataire)").fill(TENANT);
  await assistant.getByLabel('Valeur du secret').fill('faux');
  await assistant.getByLabel("Date d'expiration").fill('2099-01-31');
  await expectReadable(page);
  await next('Continuer');
  await expect(assistant.getByText(/le secret est faux/)).toBeVisible();
  await assistant.getByLabel('Valeur du secret').fill(SECRET);
  await next('Continuer');

  await expect(assistant.getByRole('heading', { name: /Choisissez les boîtes/ })).toBeFocused();
  await assistant.getByLabel('Boîtes à ouvrir, une par ligne').fill('support@dvgroup.fr');
  await expect(assistant.getByLabel('Commandes Exchange')).toContainText(`-AppId '${CLIENT_ID}'`);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectReadable(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await next("C'est fait");

  await assistant.getByLabel('Depuis').fill('fermee@dvgroup.fr');
  await next("Envoyer l'essai");
  await expect(assistant.getByText(/ne laisse pas le service écrire/)).toBeVisible();
  await assistant.getByLabel('Depuis').fill('support@dvgroup.fr');
  await next("Envoyer l'essai");
  await expect(assistant.getByText("Microsoft a accepté l'email")).toBeVisible();
  expect(await mailTo('admin@exemple.fr')).toMatchObject({
    by: 'microsoft',
    from: 'support@dvgroup.fr',
    subject: 'Essai de Microsoft 365',
  });
  await next('Continuer');
  await expectReadable(page);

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
