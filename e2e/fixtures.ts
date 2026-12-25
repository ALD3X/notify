import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test as base } from 'playwright/test';
import { API, DASHBOARD, type Mail, type State, STATE } from './settings.ts';

export { expect };

export const state = async (): Promise<State> => (await fetch(STATE)).json();

/** Le premier email reçu à cette adresse. Il part un instant après la demande. */
export async function mailTo(address: string): Promise<Mail> {
  const find = async () => (await state()).mails.find((mail) => mail.to === address);
  await expect.poll(find, { message: `un email pour ${address}` }).toBeTruthy();
  return (await find())!;
}

/** L'API du dashboard, pour préparer un test sans passer par les pages. */
export type Admin = <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;

interface Fixtures {
  /** Une page où l'administrateur est connecté. */
  dashboard: Page;
  /** Un nom d'app par test : ils partagent la même base, et tournent en même temps. */
  app: string;
}

export const test = base.extend<Fixtures, { session: string; admin: Admin }>({
  session: [
    async ({}, use) => {
      const { email, password } = await state();
      const res = await fetch(`${API}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      await use((await res.json()).token);
    },
    { scope: 'worker' },
  ],
  admin: [
    async ({ session }, use) => {
      await use(async (method, path, body) => {
        const res = await fetch(`${API}/admin${path}`, {
          method,
          headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const answer = await res.text();
        if (!res.ok) throw new Error(`${method} ${path} : ${res.status} ${answer}`);
        return answer && JSON.parse(answer);
      });
    },
    { scope: 'worker' },
  ],
  // Une erreur dans la console fait échouer le test : une page mal reprise par React se voit là.
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (message) => {
      const expected =
        message.location().url.includes('/fonts/') || // Borna est sous licence, hors du dépôt
        message.text().includes('about:srcdoc'); // l'aperçu d'un email refuse les scripts d'axe
      if (message.type() === 'error' && !expected) problems.push(message.text());
    });
    await use(page);
    expect(problems).toEqual([]);
  },
  dashboard: async ({ page, session }, use) => {
    await page.context().addCookies([{ name: 'notify_session', value: session, url: DASHBOARD }]);
    await use(page);
  },
  app: async ({}, use, { testId, retry }) => {
    await use(`app-${testId.slice(-10)}-${retry}`);
  },
});

/** Rien ne dépasse de l'écran, et les règles d'accessibilité sont suivies. */
export async function expectReadable(page: Page) {
  const overflow = () => document.documentElement.scrollWidth - innerWidth;
  expect(await page.evaluate(overflow), 'largeur en trop').toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id} : ${nodes[0].target}`)).toEqual([]);
}
