import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RemoveRegistration } from '@/app/(admin)/admin/microsoft/remove-registration';
import { exchangeCommands, readList } from '@/lib/microsoft';
import { removeRegistration, sendTestMail } from '@/lib/microsoft-actions';
import { click, CLIENT, fill, linked, show, tested, title } from './microsoft-setup';

vi.mock('@/lib/sender-actions', () => ({ updateSender: vi.fn() }));
vi.mock('@/lib/microsoft-actions', () => ({
  saveRegistration: vi.fn(),
  removeRegistration: vi.fn(),
  sendTestMail: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

test('prépare les commandes Exchange pour les boîtes choisies', async () => {
  show(linked());
  await click('Terminer la configuration');
  const commands = () => screen.getByLabelText('Commandes Exchange').textContent;
  // Un domaine entier ne dit pas quelles boîtes ouvrir.
  expect(commands()).toContain("-Members 'support@exemple.fr'\n");
  await fill('Boîtes à ouvrir, une par ligne', 'lea@exemple.fr{enter}paul@exemple.fr');
  expect(commands()).toContain("-Members 'lea@exemple.fr', 'paul@exemple.fr'\n");
  expect(commands()).toContain(`-AppId '${CLIENT}' -ObjectId '33333333-aaaa-4bbb-8ccc-000000000003'`);

  await userEvent.click(screen.getByLabelText(/^Toutes les boîtes/));
  expect(screen.queryByLabelText('Commandes Exchange')).toBeNull();
  expect(screen.getByText('Accordez le consentement administrateur')).toBeTruthy();
});

test('prévient quand les commandes ne limiteraient rien', async () => {
  show(linked({ everywhere: true }));
  await click('Terminer la configuration');
  expect(screen.queryByText(/Retirez d'abord Mail.Send/)).toBeNull();
  await userEvent.click(screen.getByLabelText(/^Certaines boîtes/));
  expect(screen.getByText(/Retirez d'abord Mail.Send/)).toBeTruthy();
});

test("rien de ce qui est saisi ne peut devenir une commande", () => {
  const service = { clientId: CLIENT, objectId: null };
  const text = exchangeCommands(service, ["o'brien@exemple.fr", "x’; Remove-Mailbox@y.fr", '$(whoami)@y.fr']);
  expect(text).toContain("-Members 'o''brien@exemple.fr'\n");
  expect(text).not.toMatch(/Remove-Mailbox|whoami/);
  expect(text).toContain("-ObjectId 'ID-D-OBJET'");
  expect(exchangeCommands(service, [])).toContain("-Members 'support@entreprise.fr'");
  expect(readList(' a@b.fr,\n\nc@d.fr ; @e.fr ')).toEqual(['a@b.fr', 'c@d.fr', '@e.fr']);
});

test("l'essai dit où regarder, ou pourquoi il a échoué", async () => {
  show(tested);
  await click('Envoyer un essai');
  expect(screen.getByLabelText<HTMLInputElement>('Depuis').value).toBe('support@exemple.fr');
  vi.mocked(sendTestMail).mockResolvedValueOnce({ ok: false, error: 'Boîte fermée.' });
  await click("Envoyer l'essai");
  expect(await screen.findByText('Boîte fermée.')).toBeTruthy();
  expect(screen.getByText(/de 30 minutes à 2 heures/)).toBeTruthy();

  vi.mocked(sendTestMail).mockResolvedValueOnce({ ok: true, data: null });
  await click("Envoyer l'essai");
  expect(await screen.findByText("Microsoft a accepté l'email")).toBeTruthy();
  expect(screen.queryByText('Boîte fermée.')).toBeNull();
  await click('Continuer');
  expect(title()).toBe('Ouvrez des adresses à vos apps');
  const [boutique, agenda] = within(screen.getByRole('dialog')).getAllByRole('link');
  expect([boutique.textContent, boutique.getAttribute('href')]).toEqual([
    'Modifier les adresses de boutique',
    '/apps/boutique/settings#microsoft',
  ]);
  expect(agenda.textContent).toBe('Ouvrir des adresses à agenda');
});

test('retirer Microsoft 365 dit quelles apps ne pourront plus écrire', async () => {
  vi.mocked(removeRegistration).mockResolvedValue({ ok: true, data: null });
  render(<RemoveRegistration apps={['agenda', 'boutique']} />);
  await click('Retirer');
  expect(removeRegistration).not.toHaveBeenCalled();
  expect(screen.getByText(/^Tous les emails de agenda, boutique passent par Microsoft/)).toBeTruthy();
  await click('Retirer Microsoft 365');
  expect(removeRegistration).toHaveBeenCalled();
});
