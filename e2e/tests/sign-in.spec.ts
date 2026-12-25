import { expect, state, test } from '../fixtures.ts';
import { DASHBOARD } from '../settings.ts';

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
