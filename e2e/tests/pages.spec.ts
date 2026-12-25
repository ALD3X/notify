import { expect, expectReadable, test } from '../fixtures.ts';

/** Avec les données de la commande « demo ». */
const PAGES = [
  '/',
  '/?period=live',
  '/log',
  '/alerts',
  '/alerts/past',
  '/alerts/rules',
  '/alerts/rules/new',
  '/alerts/settings',
  '/admin/users',
  '/admin/users/new',
  '/admin/roles',
  '/admin/roles/new',
  '/admin/sso',
  '/admin/microsoft',
  '/admin/history',
  '/account',
  '/new-app',
  '/apps/boutique',
  '/apps/boutique/log',
  '/apps/boutique/messages',
  '/apps/boutique/messages/order.shipped',
  '/apps/boutique/new-message',
  '/apps/boutique/copy-messages',
  '/apps/boutique/settings',
  '/apps/boutique/settings/style',
];

for (const path of PAGES) {
  test(`${path} se lit sur un ordinateur, sur un téléphone et avec un lecteur d'écran`, async ({
    dashboard: page,
  }) => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectReadable(page);
    }
  });
}

test('les pages ouvertes à tous se lisent aussi', async ({ page }) => {
  for (const path of ['/login', '/login?refus=unknown', '/invitation#x', '/preferences/x']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectReadable(page);
  }
});
