import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { GroupsForm } from '@/app/(admin)/admin/sso/groups-form';
import { TwoFactorPolicyForm } from '@/app/(admin)/admin/sso/two-factor-policy';
import { TwoFactor } from '@/app/(admin)/account/two-factor';
import { saveSsoGroups } from '@/lib/sso-actions';
import {
  confirmTwoFactor,
  removeTwoFactor,
  renewCodes,
  saveTwoFactorPolicy,
  startTwoFactor,
} from '@/lib/two-factor-actions';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/sso-actions', () => ({ saveSsoGroups: vi.fn() }));
vi.mock('@/lib/two-factor-actions', () => ({
  startTwoFactor: vi.fn(),
  confirmTwoFactor: vi.fn(),
  renewCodes: vi.fn(),
  removeTwoFactor: vi.fn(),
  saveTwoFactorPolicy: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const state = { on: false, codesLeft: 0, required: false, mustEnroll: false };
const refuse = (error: string) => ({ ok: false as const, error });

test('relie un téléphone, puis montre une seule fois les codes de secours', async () => {
  render(<TwoFactor {...state} />);
  await click('Activer');
  vi.mocked(startTwoFactor).mockResolvedValueOnce(refuse("Le mot de passe actuel n'est pas le bon."));
  await userEvent.type(screen.getByLabelText('Mot de passe actuel'), 'mauvais');
  await click('Continuer');
  expect(await screen.findByText("Le mot de passe actuel n'est pas le bon.")).toBeTruthy();

  const data = { secret: 'ABCDEFGHIJKLMNOP', image: 'data:image/svg+xml,x' };
  vi.mocked(startTwoFactor).mockResolvedValueOnce({ ok: true, data });
  await userEvent.type(screen.getByLabelText('Mot de passe actuel'), 'secret');
  await click('Continuer');
  expect(await screen.findByAltText('QR code à scanner')).toBeTruthy();
  expect(screen.getByText('ABCD EFGH IJKL MNOP')).toBeTruthy();

  vi.mocked(confirmTwoFactor).mockResolvedValueOnce({ ok: true, data: { codes: ['AAAAA-BBBBB', 'CCCCC-DDDDD'] } });
  await userEvent.type(screen.getByLabelText('Code à 6 chiffres'), '123456');
  await click('Activer');
  expect(await screen.findByLabelText('Codes de secours')).toHaveProperty('textContent', 'AAAAA-BBBBB\nCCCCC-DDDDD');
  expect(confirmTwoFactor).toHaveBeenCalledWith('123456');
  expect(router.refresh).not.toHaveBeenCalled(); // la page ne doit pas les effacer
  await click('Je les ai gardés');
  expect(screen.queryByLabelText('Codes de secours')).toBeNull();
  expect(router.refresh).toHaveBeenCalled();
});

test('ne propose pas de la retirer à qui on l’impose', async () => {
  const { unmount } = render(<TwoFactor {...state} on codesLeft={2} required />);
  expect(screen.queryByRole('button', { name: 'Retirer' })).toBeNull();
  expect(screen.getByText(/^2.codes de secours restants$/).className).toBe('badge warning');
  vi.mocked(renewCodes).mockResolvedValue({ ok: true, data: { codes: ['X'] } });
  await click('Créer de nouveaux codes');
  await userEvent.type(screen.getByLabelText('Code'), '123456');
  await click('Créer de nouveaux codes');
  expect(await screen.findByLabelText('Codes de secours')).toBeTruthy();
  unmount();

  render(<TwoFactor {...state} on codesLeft={8} />);
  vi.mocked(removeTwoFactor).mockResolvedValue(refuse('Pas le bon.'));
  await click('Retirer');
  await userEvent.type(screen.getByLabelText('Code'), '1');
  await click('Retirer');
  expect(await screen.findByText('Pas le bon.')).toBeTruthy();
});

test("un administrateur choisit à qui l'imposer", async () => {
  vi.mocked(saveTwoFactorPolicy).mockResolvedValue({ ok: true, data: null });
  render(<TwoFactorPolicyForm policy="admins" />);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Enregistrer' }).disabled).toBe(true);
  await userEvent.click(screen.getByLabelText(/^Tout le monde/));
  await click('Enregistrer');
  expect(saveTwoFactorPolicy).toHaveBeenCalledWith('everyone');
});

test('un groupe donne un rôle', async () => {
  vi.mocked(saveSsoGroups).mockResolvedValue({ ok: true, data: null });
  const old = { group: 'g1', name: 'Direction', role: 'r1' };
  const roles = [{ id: 'r1', name: 'Administrateur' }, { id: 'r2', name: 'Support' }];
  render(<GroupsForm groups={[old]} roles={roles} microsoft />);
  await click('Ajouter un groupe');
  await userEvent.type(screen.getAllByLabelText('Nom du groupe')[1], 'Support');
  await userEvent.type(screen.getAllByLabelText("ID d'objet du groupe")[1], ' g2 ');
  await userEvent.selectOptions(screen.getAllByLabelText('Rôle donné')[1], 'Support');
  await click('Retirer Direction');
  await click('Enregistrer');
  expect(saveSsoGroups).toHaveBeenCalledWith([{ group: 'g2', name: 'Support', role: 'r2' }]);
});
