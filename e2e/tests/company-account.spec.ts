import { expect, expectReadable, state, test } from '../fixtures.ts';
import { DASHBOARD } from '../settings.ts';

test("de l'assistant à la page de connexion, le compte de l'entreprise s'ouvre après un essai", async ({
  dashboard: page,
  admin,
  browser,
}) => {
  const { provider } = await state();
  await admin('DELETE', '/sso'); // s'il s'agit d'un nouvel essai de ce test
  const context = await browser.newContext({ baseURL: DASHBOARD });
  const guest = await context.newPage();
  const enter = guest.getByRole('link', { name: 'Se connecter avec DVGroup' });

  await page.goto('/admin/sso');
  await page.getByRole('button', { name: 'Configurer la connexion' }).click();
  const assistant = page.getByRole('dialog', { name: "Compte de l'entreprise" });
  const next = (name: string) => assistant.getByRole('button', { name, exact: true }).click();
  await expectReadable(page);
  await assistant.getByRole('radio', { name: /Un autre fournisseur/ }).check();
  await next('Continuer');
  await expect(assistant.getByLabel('Adresse de retour')).toHaveText(
    `${DASHBOARD}/login/sso/callback`,
  );
  await assistant.getByLabel('Identifiant du client').fill('notify');
  await assistant.getByLabel('Adresse du fournisseur').fill(provider);
  await assistant.getByLabel('Son nom').fill('DVGroup');
  await assistant.getByLabel('Valeur du secret').fill('faux');
  await next('Continuer');
  await expect(assistant.getByText(/refuse cet identifiant ou ce secret/)).toBeVisible();
  await expectReadable(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectReadable(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await assistant.getByLabel('Valeur du secret').fill('secret');
  await next('Continuer');
  await expect(assistant.getByRole('heading', { name: /pour essayer/ })).toBeFocused();
  await expectReadable(page);
  await guest.goto('/login');
  await expect(enter).toBeHidden(); // rien ne change avant l'essai

  // Le faux fournisseur connecte Zoé : la connexion marche, sans relier l'administrateur.
  await next('Se connecter avec DVGroup');
  await expect(assistant.getByText('La page de connexion propose DVGroup')).toBeVisible();
  await expect(assistant.getByText(/un autre compte que le vôtre/)).toBeVisible();
  await expect(page).toHaveURL('/admin/sso');
  await expectReadable(page);
  await next('Continuer');
  await assistant.getByRole('radio', { name: /DVGroup seulement/ }).check();
  await expect(assistant.getByRole('button', { name: 'Terminer' })).toBeDisabled();
  await expectReadable(page);
  await assistant.getByRole('radio', { name: /ou un compte local/ }).check();
  await next('Terminer');
  await expect(assistant).toBeHidden();
  await expect(page.getByRole('definition').getByText('Acceptés aussi')).toBeVisible();
  await expectReadable(page);

  // La page de connexion laisse le choix.
  await guest.reload();
  await expect(guest.getByLabel('Mot de passe')).toBeHidden();
  await expectReadable(guest);
  await guest.getByRole('link', { name: 'Se connecter avec un compte local' }).click();
  await expect(guest.getByLabel('Mot de passe')).toBeVisible();
  await expect(guest).toHaveTitle(/Connexion/);
  await expectReadable(guest);
  await guest.getByRole('link', { name: 'Se connecter autrement' }).click();
  await enter.click();
  await expect(guest.getByText('Demandez à un administrateur de vous inviter')).toBeVisible();
  const role = await admin<{ id: string }>('POST', '/roles', {
    name: 'Lecture de la boutique',
    admin: false,
    permissions: [{ app: 'boutique', read: true, write: false, delete: false }],
  });
  await admin('POST', '/users', { email: 'zoe@exemple.fr', roles: [role.id] });
  await enter.click();
  await expect(guest).toHaveURL('/');
  await guest.getByRole('link', { name: 'zoe@exemple.fr' }).click();
  await expect(guest.getByText('Vous vous connectez avec DVGroup')).toBeVisible();
  await context.close();
});
