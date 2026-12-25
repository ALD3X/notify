import { DASHBOARD } from '../settings.ts';
import { expect, state, test } from '../fixtures.ts';

test('se connecter, puis se déconnecter', async ({ page }) => {
  const { email, password } = await state();
  await page.goto('/alerts');
  await expect(page).toHaveURL('/login');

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

test("le compte de l'entreprise ouvre le dashboard à qui a été invité", async ({ page, admin }) => {
  const enter = page.getByRole('link', { name: 'Se connecter avec Microsoft' });
  await page.goto('/login');
  await enter.click();
  await expect(page.getByText('Demandez à un administrateur de vous inviter')).toBeVisible();

  const role = await admin<{ id: string }>('POST', '/roles', {
    name: 'Lecture de la boutique',
    admin: false,
    permissions: [{ app: 'boutique', read: true, write: false, delete: false }],
  });
  await admin('POST', '/users', { email: 'zoe@exemple.fr', roles: [role.id] });
  await enter.click();
  await expect(page).toHaveURL('/');
  await page.getByRole('link', { name: 'zoe@exemple.fr' }).click();
  await expect(page.getByText('Vous vous connectez avec Microsoft')).toBeVisible();
});

test('sans JavaScript, on peut encore se connecter', async ({ browser }) => {
  const { email, password } = await state();
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: DASHBOARD });
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Vue d'ensemble" })).toBeVisible();
  await context.close();
});
