import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { MessageEditor } from '@/components/message-editor';
import { MessagePreview } from '@/components/message-preview';
import { previewMessage, saveMessage } from '@/lib/message-actions';
import { fill, props, saveButton, shown } from './editor-setup';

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

test("propose une valeur d'exemple par variable, et la donne à l'aperçu", async () => {
  shown({ email: { title: 'Commande 42', html: '<p>Merci</p>', text: 'Merci' } });
  render(<MessageEditor {...props} />);
  fill('Objet', 'Commande {{numero}}');
  fill('Contenu', 'Bonjour {{prenom}}');
  fill('Bouton (facultatif)', 'Suivre {{colis}}');
  fill('Page à ouvrir (facultatif)', '/commandes/{{numero}}');
  fill('numero', '42');
  expect(screen.getByLabelText('prenom')).toBeTruthy();
  expect(await screen.findByRole('heading', { name: 'Commande 42' })).toBeTruthy();
  // Un seul appel, une fois la frappe terminée.
  expect(vi.mocked(previewMessage).mock.calls).toEqual([
    [
      'boutique',
      {
        link: '/commandes/{{numero}}',
        label: null,
        email: {
          title: 'Commande {{numero}}',
          body: 'Bonjour {{prenom}}',
          format: 'text',
          button: 'Suivre {{colis}}',
        },
        push: null,
        inbox: null,
        data: { numero: '42', prenom: '{{prenom}}', colis: '{{colis}}' },
      },
    ],
  ]);
});

test('crée un message, sauf si son événement en a déjà un', async () => {
  vi.mocked(saveMessage).mockResolvedValue({ ok: true, data: null });
  const user = userEvent.setup();
  render(<MessageEditor {...props} taken={['order.paid']} />);
  fill('Événement', 'order.paid');
  fill('Objet', 'Merci');
  fill('Contenu', 'Merci !');
  await user.click(saveButton());
  await screen.findByText("L'événement order.paid a déjà un message.");
  expect(saveMessage).not.toHaveBeenCalled();

  fill('Événement', 'order.refunded');
  await user.click(saveButton());
  await vi.waitFor(() =>
    expect(router.push).toHaveBeenCalledWith('/apps/boutique/messages/order.refunded'),
  );
  expect(saveMessage).toHaveBeenCalledWith('boutique', 'order.refunded', {
    anytime: false,
    link: null,
    label: null,
    group: null,
    email: { title: 'Merci', body: 'Merci !', format: 'text', button: null },
    push: null,
    inbox: null,
  });
});

test("l'aperçu n'exécute rien de ce que contient l'email", () => {
  const html = '<p>Bonjour</p><script>alert(1)</script>';
  render(
    <MessagePreview
      email={{ title: '<b>Bonjour</b>', html, text: 'Bonjour' }}
      push={{ title: 'Colis', body: 'En route', link: '/colis/%7B%7Bnumero%7D%7D' }}
      inbox={null}
      sender="Ma Boutique"
    />,
  );
  const frame = screen.getByTitle("Aperçu de l'email");
  expect(frame.getAttribute('sandbox')).toBe('');
  expect(frame.getAttribute('srcdoc')).toContain(html);
  expect(screen.getByRole('heading', { name: '<b>Bonjour</b>' })).toBeTruthy(); // du simple texte
  expect(screen.getByText('Ouvre /colis/{{numero}}')).toBeTruthy();
});
