import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { FirebaseKey } from '@/app/(admin)/apps/[id]/settings/firebase-key';
import { KeyManager } from '@/app/(admin)/apps/[id]/settings/key-manager';
import { createKey, revokeKey, saveFirebaseKey } from '@/lib/app-actions';

vi.mock('@/lib/app-actions', () => ({
  createKey: vi.fn(),
  revokeKey: vi.fn(),
  saveFirebaseKey: vi.fn(),
  removeFirebaseKey: vi.fn(),
}));

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const drop = (content: string) =>
  userEvent.upload(
    screen.getByLabelText(/Glissez le fichier/),
    new File([content], 'cle.json', { type: 'application/json' }),
  );
const keys = [
  { id: 'k1', name: 'Serveur', hint: 'ntf_abcde', created: '1 déc.', lastUsed: null },
];

test('un changement de projet Firebase se confirme avant de renvoyer la même clé', async () => {
  vi.mocked(saveFirebaseKey)
    .mockResolvedValueOnce({ confirm: 'Cette clé vient du projet « autre ».' })
    .mockResolvedValueOnce({ saved: true, message: 'Clé vérifiée et enregistrée.' });
  render(<FirebaseKey app="boutique" linked removable />);
  await drop('{"project_id":"autre"}');
  await screen.findByText('Cette clé vient du projet « autre ».');
  expect(saveFirebaseKey).toHaveBeenLastCalledWith('boutique', '{"project_id":"autre"}', false);

  await click('Changer de projet');
  await screen.findByText('Clé vérifiée et enregistrée.');
  expect(saveFirebaseKey).toHaveBeenLastCalledWith('boutique', '{"project_id":"autre"}', true);
});

test("annuler le changement de projet n'envoie rien de plus", async () => {
  vi.mocked(saveFirebaseKey).mockResolvedValue({ confirm: 'Autre projet.' });
  render(<FirebaseKey app="boutique" linked removable />);
  await drop('{}');
  await screen.findByText('Autre projet.');
  await click('Annuler');
  expect(screen.queryByText('Autre projet.')).toBeNull();
  expect(saveFirebaseKey).toHaveBeenCalledTimes(1);
});

test("un fichier trop gros n'est pas envoyé", async () => {
  render(<FirebaseKey app="boutique" linked={false} removable={false} />);
  await drop('x'.repeat(20_001));
  await screen.findByText('Ce fichier est trop gros pour être une clé Firebase.');
  expect(saveFirebaseKey).not.toHaveBeenCalled();
});

test('une clé ne se révoque pas en un seul clic', async () => {
  vi.mocked(revokeKey).mockResolvedValue({ saved: true });
  render(<KeyManager app="boutique" notifyUrl="http://api" keys={keys} />);
  await click('Révoquer la clé Serveur');
  await click('Annuler');
  expect(revokeKey).not.toHaveBeenCalled();
  await click('Révoquer la clé Serveur');
  await click('Révoquer la clé');
  expect(revokeKey).toHaveBeenCalledWith('boutique', 'k1');
});

test("affiche la nouvelle clé, prête à coller dans l'app", async () => {
  vi.mocked(createKey).mockResolvedValue({ key: 'ntf_nouvelle' });
  render(<KeyManager app="boutique" notifyUrl="http://api:3100" keys={[]} />);
  await userEvent.type(screen.getByLabelText('Nouvelle clé'), 'Serveur 2');
  await click('Créer une clé');
  expect((await screen.findByLabelText('Variables à copier')).textContent).toBe(
    'NOTIFY_URL=http://api:3100\nNOTIFY_API_KEY=ntf_nouvelle',
  );
});
