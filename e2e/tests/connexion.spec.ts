import { codeOf, stepAt } from '../../apps/api/dist/admin/totp.js';
import { DASHBOARD } from '../settings.ts';
import { expect, expectReadable, state, test } from '../fixtures.ts';

test('se connecter, puis se déconnecter', async ({ page }) => {
  const { email, password } = await state();
  await page.goto('/alerts');
  await expect(page).toHaveURL('/login');

  await page.goto('/login?compte=local');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill('mauvais');
  const enter = page.getByRole('button', { name: 'Se connecter', exact: true });
  await enter.click();
  await expect(page.getByText('Email ou mot de passe incorrect.')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(email);

  await page.getByLabel('Mot de passe').fill(password);
  await enter.click();
  await expect(page.getByRole('heading', { name: "Vue d'ensemble" })).toBeVisible();

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL('/login');
});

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

test('sans JavaScript, on peut encore se connecter', async ({ browser }) => {
  const { email, password } = await state();
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: DASHBOARD });
  const page = await context.newPage();
  await page.goto('/login?compte=local'); // que l'autre compte soit déjà réglé ou non
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Vue d'ensemble" })).toBeVisible();
  await context.close();
});

test('la double authentification demande un code après le mot de passe', async ({ admin, browser, app }) => {
  const email = `${app}@exemple.fr`;
  const password = 'un mot de passe assez long';
  const [{ id }] = await admin<{ id: string }[]>('GET', '/roles');
  const { token } = await admin<{ token: string }>('POST', '/users', { email, roles: [id] });
  const context = await browser.newContext({ baseURL: DASHBOARD });
  const page = await context.newPage();
  await page.goto(`/invitation#${token}`);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Enregistrer et se connecter' }).click();
  await expect(page).toHaveURL('/');

  await page.goto('/account');
  await page.getByRole('button', { name: 'Activer' }).click();
  await page.locator('#current-password').fill(password);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByAltText('QR code à scanner')).toBeVisible();
  await page.getByText('Je ne peux pas scanner').click();
  await expectReadable(page);
  const secret = (await page.locator('.enroll code').innerText()).replaceAll(' ', '');
  const step = stepAt(Date.now());
  await page.getByLabel('Code à 6 chiffres').fill(codeOf(secret, step));
  await page.getByRole('button', { name: 'Activer' }).click();
  const [backup] = (await page.getByLabel('Codes de secours').innerText()).split('\n');
  await expectReadable(page);
  await page.getByRole('button', { name: 'Je les ai gardés' }).click();
  await expect(page.getByText('codes de secours restants')).toBeVisible();

  const signIn = async () => {
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await page.goto('/login?compte=local');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Entrez votre code' })).toBeVisible();
  };
  await signIn();
  await expectReadable(page);
  await page.getByLabel('Code', { exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText("Ce code n'est pas le bon")).toBeVisible();
  // Celui de l'activation a déjà servi : on prend le suivant.
  await page.getByLabel('Code', { exact: true }).fill(codeOf(secret, step + 1));
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL('/');
  await signIn();
  await page.getByLabel('Code', { exact: true }).fill(backup.toLowerCase());
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL('/');
  await context.close();
});
