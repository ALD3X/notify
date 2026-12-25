import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { MicrosoftAssistant } from '@/app/(admin)/admin/microsoft/microsoft-assistant';
import { RemoveRegistration } from '@/app/(admin)/admin/microsoft/remove-registration';
import { SenderForm } from '@/app/(admin)/apps/[id]/settings/sender-form';
import { ChannelPanels } from '@/components/channel-panels';
import { SendTable } from '@/components/send-table';
import { updateSender } from '@/lib/sender-actions';
import { daysLeft, exchangeCommands, readList } from '@/lib/microsoft';
import { removeRegistration, saveRegistration, sendTestMail } from '@/lib/microsoft-actions';
import type { Microsoft, Stats, Totals } from '@/lib/types';
import { app, send } from './fixtures';

vi.mock('@/lib/sender-actions', () => ({ updateSender: vi.fn() }));
vi.mock('@/lib/microsoft-actions', () => ({
  saveRegistration: vi.fn(),
  removeRegistration: vi.fn(),
  sendTestMail: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

const CLIENT = '22222222-aaaa-4bbb-8ccc-000000000002';
const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
const none: Microsoft = {
  link: null,
  canSave: true,
  dryRun: false,
  apps: [
    { id: 'boutique', senders: ['support@exemple.fr', '@exemple.fr'], sender: null },
    { id: 'agenda', senders: [], sender: null },
  ],
};
const linked = (more: Partial<NonNullable<Microsoft['link']>> = {}): Microsoft => ({
  ...none,
  link: {
    tenant: TENANT,
    clientId: CLIENT,
    objectId: '33333333-aaaa-4bbb-8ccc-000000000003',
    everywhere: false,
    testedAt: null,
    expiresOn: '2027-06-12',
    savedAt: '2026-12-25T10:00:00Z',
    savedBy: 'moi@exemple.fr',
    ...more,
  },
});
const tested = linked({ testedAt: '2026-12-25T11:00:00Z' });

const show = (microsoft: Microsoft) =>
  render(<MicrosoftAssistant microsoft={microsoft} email="moi@exemple.fr" />);
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const title = () => screen.getByRole('heading', { level: 3 }).textContent;
const fill = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, value);
};

test("s'ouvre là où la configuration en est", async () => {
  for (const [microsoft, button, expected] of [
    [none, 'Relier Microsoft 365', 'Inscrivez le service chez Microsoft'],
    [linked(), 'Terminer la configuration', 'Choisissez les boîtes ouvertes au service'],
    [tested, 'Envoyer un essai', 'Envoyez-vous un email'],
    [tested, 'Modifier', "L'inscription du service"],
  ] as const) {
    const { unmount } = show(microsoft);
    await click(button);
    expect(title()).toBe(expected);
    unmount();
  }
});

test("l'inscription est vérifiée avant de passer à la suite", async () => {
  const { rerender } = show(none);
  await click('Relier Microsoft 365');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Boîtes ouvertes/ }).disabled).toBe(true);
  await fill("ID d'application (client)", ` ${CLIENT} `);
  await fill("ID de l'annuaire (locataire)", TENANT);
  await fill('Valeur du secret', 'abc~def');
  await fill("Date d'expiration", '2027-06-12');

  vi.mocked(saveRegistration).mockResolvedValueOnce({ ok: false, error: 'le secret est faux.' });
  await click('Continuer');
  expect(await screen.findByText('le secret est faux.')).toBeTruthy();
  expect(title()).toBe('Inscrivez le service chez Microsoft');

  vi.mocked(saveRegistration).mockResolvedValueOnce({ ok: true, data: null });
  await click('Continuer');
  expect(saveRegistration).toHaveBeenLastCalledWith({
    tenant: TENANT,
    clientId: CLIENT,
    secret: 'abc~def',
    expiresOn: '2027-06-12',
  });
  rerender(<MicrosoftAssistant microsoft={linked()} email="moi@exemple.fr" />);
  expect(title()).toBe('Choisissez les boîtes ouvertes au service');
});

test('corriger la date ne demande pas le secret, changer d’inscription si', async () => {
  show(tested);
  await click('Modifier');
  await click('Continuer');
  expect(saveRegistration).not.toHaveBeenCalled(); // rien n'a changé
  expect(title()).toBe('Choisissez les boîtes ouvertes au service');

  await click('Retour');
  const secret = () => screen.getByLabelText<HTMLInputElement>('Valeur du secret');
  expect(secret().required).toBe(false);
  await fill("ID d'application (client)", TENANT);
  expect(secret().required).toBe(true);
});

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

test("l'expéditeur d'une app ne propose Microsoft que si le service y est relié", async () => {
  vi.mocked(updateSender).mockResolvedValue({ saved: true });
  const { unmount } = render(<SenderForm {...app} />);
  expect(screen.queryByRole('radio')).toBeNull();
  unmount();

  render(<SenderForm {...app} microsoft />);
  expect(screen.getByText(/authentifié dans SendGrid/)).toBeTruthy();
  await userEvent.click(screen.getByLabelText(/^Depuis une boîte Microsoft 365/));
  expect(screen.getByText(/parmi les adresses Microsoft 365 ouvertes/)).toBeTruthy();
  await click('Enregistrer');
  expect(vi.mocked(updateSender).mock.lastCall?.slice(0, 2)).toEqual(['boutique', 'microsoft']);
  expect(await screen.findByText('Enregistré.')).toBeTruthy();
  // React vide le formulaire après coup : le choix doit rester.
  expect(screen.getByLabelText<HTMLInputElement>(/^Depuis une boîte Microsoft 365/).checked).toBe(true);
});

test('le journal dit de quelle boîte part un email', () => {
  const mail = { ...send, via: 'microsoft' as const, sender: 'lea@dvgroup.fr' };
  render(<SendTable sends={[mail]} timezone="Europe/Paris" label="Journal" />);
  expect(screen.getByText(/^de.lea@dvgroup\.fr$/)).toBeTruthy();
  expect(screen.getByText(/^Parti en 2.s, par Microsoft 365$/)).toBeTruthy();
});

test('un email sans suivi ne passe pas pour un email sans nouvelles', () => {
  const totals = { email: 100, microsoft: 30, backup: 0, delivered: 65, rejected: 1, push: 0, skipped: 0, inbox: 0, opened: 0, clicked: 0, complained: 0 } as Totals;
  render(<ChannelPanels {...({ totals, tracking: true, devices: { total: 0, users: 0 }, delays: [] } as unknown as Stats)} />);
  const value = (label: string) =>
    screen.getByText(label).closest('li, div, tr')?.textContent?.replace(/\s/g, ' ');
  expect(value('Par Microsoft 365')).toContain('30');
  expect(value('Sans nouvelles')).toMatch(/Sans nouvelles\D*4\b/);
  expect(screen.queryByText('Par le secours')).toBeNull();
});

test('compte les jours d’un secret selon le calendrier de l’entreprise', () => {
  const late = new Date('2026-12-25T23:30:00Z'); // déjà le 26 à Paris
  expect(daysLeft('2026-12-27', 'Europe/Paris', late)).toBe(1);
  expect(daysLeft('2026-12-27', 'UTC', late)).toBe(2);
  expect(daysLeft('2026-12-25', 'Europe/Paris', late)).toBe(-1);
});
