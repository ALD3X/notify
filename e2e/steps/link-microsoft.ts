import type { Page } from 'playwright/test';
import { CLIENT_ID, SECRET, TENANT } from '../../apps/api/test/microsoft-registration.mjs';
import { expect, expectReadable, mailTo } from '../fixtures.ts';

/** Suit l'assistant jusqu'au bout, avec un secret faux puis une boîte fermée en chemin. */
export async function linkMicrosoft(page: Page) {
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
  return assistant;
}
