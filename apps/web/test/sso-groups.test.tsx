import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { GroupsForm } from '@/app/(admin)/admin/sso/groups-form';
import { saveSsoGroups } from '@/lib/sso-actions';

vi.mock('@/lib/sso-actions', () => ({ saveSsoGroups: vi.fn() }));

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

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
