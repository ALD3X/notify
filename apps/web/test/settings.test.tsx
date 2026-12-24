import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { KeyManager } from '@/app/(admin)/apps/[id]/settings/key-manager';
import { createKey, revokeKey } from '@/lib/app-actions';

vi.mock('@/lib/app-actions', () => ({ createKey: vi.fn(), revokeKey: vi.fn() }));

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const all = { write: true, delete: true };
const keys = [
  { id: 'k1', name: 'Serveur', hint: 'ntf_abcde', created: '1 déc.', lastUsed: null },
];

test('une clé ne se révoque pas en un seul clic', async () => {
  vi.mocked(revokeKey).mockResolvedValue({ saved: true });
  render(<KeyManager app="boutique" rights={all} notifyUrl="http://api" keys={keys} />);
  await click('Révoquer la clé Serveur');
  await click('Annuler');
  expect(revokeKey).not.toHaveBeenCalled();
  await click('Révoquer la clé Serveur');
  await click('Révoquer la clé');
  expect(revokeKey).toHaveBeenCalledWith('boutique', 'k1');
});

test("affiche la nouvelle clé, prête à coller dans l'app", async () => {
  vi.mocked(createKey).mockResolvedValue({ key: 'ntf_nouvelle' });
  render(<KeyManager app="boutique" rights={all} notifyUrl="http://api:3100" keys={[]} />);
  await userEvent.type(screen.getByLabelText('Nouvelle clé'), 'Serveur 2');
  await click('Créer une clé');
  expect((await screen.findByLabelText('Variables à copier')).textContent).toBe(
    'NOTIFY_URL=http://api:3100\nNOTIFY_API_KEY=ntf_nouvelle',
  );
});

test('les boutons suivent les droits de la personne', () => {
  const show = (rights: typeof all) =>
    render(<KeyManager app="boutique" rights={rights} notifyUrl="http://api" keys={keys} />);
  const names = () => screen.queryAllByRole('button').map((b) => b.textContent);

  const { unmount } = show({ write: false, delete: false });
  expect(screen.getByText('Serveur')).toBeTruthy();
  expect(names()).toEqual([]);
  unmount();
  show({ write: false, delete: true });
  expect(names()).toEqual(['Révoquer']);
});
