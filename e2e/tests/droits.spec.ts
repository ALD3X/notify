import { DASHBOARD } from '../settings.ts';
import { expect, test } from '../fixtures.ts';

test("une personne invitée choisit son mot de passe, et ne voit que ce que son rôle permet", async ({
  dashboard: page,
  admin,
  app,
  browser,
}) => {
  await admin('POST', '/apps', { id: app, senderName: '', senderEmail: 'a@boutique.fr' });
  const email = `${app}@exemple.fr`;

  await page.goto('/admin/roles/new');
  await page.getByLabel('Nom').fill(`Support ${app}`);
  await page.getByRole('checkbox', { name: `Lire, ${app}` }).check();
  await page.getByRole('button', { name: 'Créer le rôle' }).click();
  await expect(page).toHaveURL('/admin/roles');
  await page.goto('/admin/users/new');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('checkbox', { name: `Support ${app}` }).check();
  await page.getByRole('button', { name: "Créer le lien d'invitation" }).click();
  const link = await page.getByLabel('Lien à transmettre').innerText();

  const context = await browser.newContext({ baseURL: DASHBOARD });
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByLabel('Email')).toHaveValue(email);
  await guest.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await guest.getByRole('button', { name: 'Enregistrer et se connecter' }).click();
  await expect(guest).toHaveURL('/');

  const navigation = guest.getByRole('navigation', { name: 'Navigation principale' });
  await expect(navigation.getByRole('link', { name: app })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'boutique' })).toBeHidden();
  await expect(navigation.getByRole('link', { name: 'Administration' })).toBeHidden();
  await expect(navigation.getByRole('link', { name: 'Ajouter une app' })).toBeHidden();
  for (const path of [
    '/apps/boutique',
    '/admin/users',
    '/admin/sso',
    '/admin/microsoft',
    '/new-app',
    `/apps/${app}/new-message`,
  ]) {
    await guest.goto(path);
    await expect(guest.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
  }
  await guest.goto(`/apps/${app}/settings`);
  await expect(guest.getByText("Horaires d'envoi")).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Suspendre les envois' })).toBeHidden();

  // Le lien ne sert qu'une fois.
  await guest.goto('about:blank');
  await guest.goto(link);
  await expect(guest.getByText('Ce lien a déjà servi ou a expiré')).toBeVisible();
  await context.close();
});
