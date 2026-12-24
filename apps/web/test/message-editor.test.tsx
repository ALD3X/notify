import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { MessageEditor } from '@/components/message-editor';
import { MessagePreview } from '@/components/message-preview';
import { saveMessage } from '@/lib/app-actions';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/app-actions', () => ({
  saveMessage: vi.fn(),
  deleteMessage: vi.fn(),
  sendTest: vi.fn(),
}));

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saveButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Enregistrer' });
const message = {
  event: 'order.shipped',
  email: { title: 'Colis {{numero}}', body: '<p>En route</p>' },
  push: { title: 'Colis expédié', body: 'En route' },
};

test("propose une valeur d'exemple par variable, et la montre dans l'aperçu", () => {
  render(<MessageEditor app="boutique" sender="Ma Boutique" />);
  fill('Objet', 'Commande {{numero}}');
  fill('Contenu HTML', '<p>{{prenom}}, commande {{numero}}</p>');
  fill('numero', '42');
  expect(screen.getByLabelText('prenom')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Commande 42' })).toBeTruthy();
});

test('crée un message, sauf si son événement en a déjà un', async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  const user = userEvent.setup();
  render(<MessageEditor app="boutique" sender="" taken={['order.paid']} />);
  fill('Événement', 'order.paid');
  fill('Objet', 'Merci');
  fill('Contenu HTML', '<p>Merci</p>');
  await user.click(saveButton());
  await screen.findByText("L'événement order.paid a déjà un message.");
  expect(saveMessage).not.toHaveBeenCalled();

  fill('Événement', 'order.refunded');
  await user.click(saveButton());
  await vi.waitFor(() =>
    expect(router.push).toHaveBeenCalledWith('/apps/boutique/messages/order.refunded'),
  );
  expect(saveMessage).toHaveBeenCalledWith('boutique', 'order.refunded', {
    email: { title: 'Merci', body: '<p>Merci</p>' },
    push: null,
  });
});

test("une case décochée le reste après l'enregistrement", async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  render(<MessageEditor app="boutique" sender="" message={message} />);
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
  render(<MessageEditor app="boutique" sender="" message={message} />);
  expect(saveButton().disabled).toBe(true);
  await user.click(screen.getByLabelText('Envoyer un push'));
  await user.click(saveButton());
  expect(saveMessage).toHaveBeenCalledWith('boutique', 'order.shipped', {
    email: message.email,
    push: null,
  });
});

test("l'aperçu n'exécute rien : ni script du message, ni balise dans une valeur", () => {
  const nom = '<img src=x onerror=alert(1)>';
  render(
    <MessagePreview
      email={{ title: 'Bonjour {{nom}}', body: '<p>{{nom}}</p>' }}
      push={null}
      sender="Ma Boutique"
      values={{ nom }}
    />,
  );
  const frame = screen.getByTitle("Aperçu de l'email");
  expect(frame.getAttribute('sandbox')).toBe('');
  expect(frame.getAttribute('srcdoc')).toContain('<p>&#60;img');
  expect(frame.getAttribute('srcdoc')).not.toContain('<img');
  expect(screen.getByRole('heading').textContent).toBe(`Bonjour ${nom}`); // du simple texte
});
