import { expect, test } from '../fixtures.ts';

test("un clic fait avant que la page soit prête n'est pas perdu", async ({
  dashboard: page,
  admin,
  app,
}) => {
  await admin('POST', '/apps', { id: app, senderName: '', senderEmail: 'a@boutique.fr' });
  // Les scripts n'arrivent qu'après le clic, comme sur un réseau lent.
  const clicked = Promise.withResolvers<void>();
  await page.route('**/*.js', async (route) => {
    await clicked.promise;
    await route.continue();
  });
  await page.goto(`/apps/${app}/settings`, { waitUntil: 'commit' });

  const name = page.getByLabel("Nom de l'expéditeur");
  const form = page.locator('form', { has: name });
  await name.fill('Ma Boutique');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  clicked.resolve();
  await expect(form.getByText('Enregistré.')).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue('Ma Boutique');
});
