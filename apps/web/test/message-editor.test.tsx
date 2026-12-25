import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { MessageEditor } from '@/components/message-editor';
import { MessagePreview } from '@/components/message-preview';
import { previewMessage, readVersion, saveMessage } from '@/lib/app-actions';
import type { Preview } from '@/lib/types';
import { message } from './fixtures';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/app-actions', () => ({
  previewMessage: vi.fn(),
  readVersion: vi.fn(),
  saveMessage: vi.fn(),
  deleteMessage: vi.fn(),
  sendTest: vi.fn(),
}));

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saveButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Enregistrer' });
/** Changer les propriétés pendant un enregistrement perdrait parfois la mise à jour. */
const finished = () => waitFor(() => expect(saveButton().disabled).toBe(false));
const props = {
  app: 'boutique',
  sender: 'Ma Boutique',
  hours: { from: '08:00', to: '18:00' },
  canUnsubscribe: true,
};

/** L'API répond avec cet aperçu. */
const shown = (preview: Partial<Preview>) =>
  vi.mocked(previewMessage).mockResolvedValue({
    ok: true,
    data: { email: null, push: null, inbox: null, ...preview },
  });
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
  // L'enregistrement précédent peut finir juste après : le texte arrive alors avec lui.
  expect(await screen.findByText(/l'email part sans lien pour se désinscrire/)).toBeTruthy();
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
