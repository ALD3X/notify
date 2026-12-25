import { notify } from '../../client/notify.ts';
import { expect, mailTo, test } from '../fixtures.ts';
import { API } from '../settings.ts';

test("une app suspendue garde ses messages jusqu'à la reprise", async ({
  dashboard: page,
  admin,
  app,
}) => {
  const { key } = await admin<{ key: string }>('POST', '/apps', {
    id: app,
    senderName: '',
    senderEmail: 'a@boutique.fr',
  });
  await admin('PUT', `/apps/${app}/messages/code`, {
    anytime: true,
    email: { title: 'Votre code', body: '{{code}}', format: 'text', button: null },
  });
  await page.goto(`/apps/${app}/settings`);
  await page.getByRole('button', { name: 'Suspendre les envois' }).click();
  await expect(page.getByText(/Envois suspendus le .* par admin@exemple.fr/)).toBeVisible();

  Object.assign(process.env, { NOTIFY_URL: API, NOTIFY_API_KEY: key });
  const max = `max-${app}@exemple.fr`;
  await notify({ userId: 'max', email: max, event: 'code', idempotencyKey: '1', data: { code: 7 } });
  await page.reload();
  await expect(page.getByText('1 message attend la reprise.')).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre les envois' }).click();
  await expect(page.getByText('Envois suspendus')).toBeHidden();
  expect((await mailTo(max)).subject).toBe('Votre code');
});
