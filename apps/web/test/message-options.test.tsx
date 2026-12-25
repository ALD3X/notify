import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { MessageEditor } from '@/components/message-editor';
import { readVersion, saveMessage } from '@/lib/message-actions';
import { fill, finished, props, saveButton, shown } from './editor-setup';
import { message } from './fixtures';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/message-actions', () => ({
  previewMessage: vi.fn(),
  readVersion: vi.fn(),
  saveMessage: vi.fn(),
  deleteMessage: vi.fn(),
  sendTest: vi.fn(),
}));

beforeEach(() => shown({}));

test("un message facultatif a besoin d'un nom, celui que voient les personnes", async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  const { rerender } = render(<MessageEditor {...props} message={message} />);
  await userEvent.click(screen.getByLabelText('Les personnes peuvent refuser ce message'));
  expect(screen.getByText(/se désinscrire s'ajoute au bas de l'email/)).toBeTruthy();
  await userEvent.click(saveButton());
  expect(saveMessage).not.toHaveBeenCalled(); // le nom est obligatoire
  fill('Nom affiché aux personnes', ' Suivi de colis ');
  await userEvent.click(saveButton());
  expect(vi.mocked(saveMessage).mock.lastCall?.[2]).toMatchObject({ label: 'Suivi de colis' });
  await finished();
  rerender(<MessageEditor {...props} canUnsubscribe={false} message={message} />);
  expect(screen.getByText(/l'email part sans lien pour se désinscrire/)).toBeTruthy();
  await userEvent.click(screen.getByLabelText('Les personnes peuvent refuser ce message'));
  expect(screen.queryByLabelText('Nom affiché aux personnes')).toBeNull();
});

test('la cloche reprend le texte du push, puis suit sa propre vie', async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  render(<MessageEditor {...props} message={message} />);
  await userEvent.click(screen.getByLabelText("Afficher dans la cloche de l'app"));
  const [, title] = screen.getAllByLabelText<HTMLInputElement>('Titre');
  expect(title.value).toBe('Colis expédié');
  fireEvent.change(title, { target: { value: 'Votre colis est parti' } });
  await userEvent.click(saveButton());
  expect(vi.mocked(saveMessage).mock.lastCall?.[2]).toMatchObject({
    push: message.push,
    inbox: { title: 'Votre colis est parti', body: 'En route' },
  });
});

test("une version passée se reprend dans l'éditeur, sans rien enregistrer", async () => {
  const version = { by: 'lea@exemple.fr', changes: ['push'] };
  const versions = [
    { id: '9', when: '24 déc. à 10:00', ...version },
    { id: '8', when: '23 déc. à 09:00', by: null, changes: [] },
  ];
  // Postgres range les champs dans un autre ordre.
  const { title, ...email } = message.email!;
  vi.mocked(readVersion).mockResolvedValue({
    ok: true,
    data: { push: null, inbox: null, link: '/avant', label: null, group: null, anytime: true, email: { ...email, title: 'Avant' } },
  });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<MessageEditor {...props} message={message} versions={versions} />);
  expect(screen.getByText('En service')).toBeTruthy();
  expect(screen.getByText('lea@exemple.fr. Changé : push.')).toBeTruthy();
  await userEvent.click(screen.getByLabelText('Reprendre la version : Avant le 23 déc. à 09:00'));
  expect(readVersion).toHaveBeenCalledWith('boutique', 'order.shipped', '8');
  expect(screen.getByLabelText<HTMLInputElement>('Objet').value).toBe('Avant');
  expect(screen.queryByLabelText('Titre')).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>('Envoyer à toute heure').checked).toBe(true);
  expect(saveMessage).not.toHaveBeenCalled();
  fill('Objet', title);
  expect(saveButton().disabled).toBe(false);
});

test('regroupe ceux qui se suivent, sans demander une valeur pour leur nombre', async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  render(<MessageEditor {...props} message={message} />);
  await userEvent.click(screen.getByLabelText('Regrouper ceux qui se suivent'));
  fill('Attendre les suivants pendant', '60');
  fill('Titre du message regroupé', '{{nombre}} colis pour {{client}}');
  expect(screen.queryByLabelText('nombre')).toBeNull();
  expect(screen.getByLabelText('client')).toBeTruthy();
  await userEvent.click(saveButton());
  expect(vi.mocked(saveMessage).mock.lastCall![2].group).toEqual({
    minutes: 60,
    title: '{{nombre}} colis pour {{client}}',
  });
});
