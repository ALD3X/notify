import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { MessageEditor } from '@/components/message-editor';
import { saveMessage } from '@/lib/message-actions';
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

test("une case décochée le reste après l'enregistrement", async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  render(<MessageEditor {...props} message={message} />);
  const push = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Envoyer un push' });
  await userEvent.click(push);
  await userEvent.click(saveButton());
  await vi.waitFor(() => expect(saveMessage).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50)); // React vide le formulaire après coup
  expect(push.checked).toBe(false);
});

test("n'enregistre que les canaux cochés, et seulement s'il y a un changement", async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  const user = userEvent.setup();
  render(<MessageEditor {...props} message={message} />);
  expect(saveButton().disabled).toBe(true);
  await user.click(screen.getByLabelText('Envoyer un push'));
  await user.click(saveButton());
  expect(saveMessage).toHaveBeenCalledWith('boutique', 'order.shipped', {
    anytime: false,
    link: message.link,
    label: null,
    group: null,
    email: message.email,
    push: null,
    inbox: null,
  });
});

test('un message en HTML le reste, sans bouton', async () => {
  render(<MessageEditor {...props} message={message} />);
  expect(screen.getByLabelText<HTMLTextAreaElement>('Contenu HTML').value).toBe('<p>En route</p>');
  expect(screen.queryByLabelText('Bouton (facultatif)')).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText('Mise en forme'), 'text');
  expect(screen.getByLabelText('Bouton (facultatif)')).toBeTruthy();
  expect(saveButton().disabled).toBe(false);
});

test("un refus mène au réglage qui manque", async () => {
  vi.mocked(saveMessage).mockResolvedValue({
    ok: false,
    error: 'Indiquez l’adresse du site.',
    link: '/apps/boutique/settings/style',
  });
  render(<MessageEditor {...props} message={message} />);
  fill('Page à ouvrir (facultatif)', '/colis/{{suivi}}');
  expect(screen.getByLabelText('suivi')).toBeTruthy();
  await userEvent.click(saveButton());
  const link = await screen.findByRole('link', { name: 'Ouvrir ce réglage' });
  expect(link.getAttribute('href')).toBe('/apps/boutique/settings/style');
});

test("un message urgent peut ignorer les horaires de l'app, si elle en a", async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  const { rerender } = render(<MessageEditor {...props} message={message} />);
  expect(screen.getByText(/Sinon, il part entre 08:00 et 18:00/)).toBeTruthy();
  await userEvent.click(screen.getByLabelText('Envoyer à toute heure'));
  await userEvent.click(saveButton());
  expect(vi.mocked(saveMessage).mock.lastCall?.[2]).toMatchObject({ anytime: true });
  await finished();
  rerender(<MessageEditor {...props} hours={null} message={message} />);
  expect(screen.queryByLabelText('Envoyer à toute heure')).toBeNull();
});
