import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RuleForm } from '@/app/(admin)/alerts/rules/rule-form';
import { saveRule } from '@/lib/alert-actions';
import type { AlertRule } from '@/lib/types';
import { channels, click, roles } from './alert-setup';

vi.mock('@/lib/alert-channel-actions', () => ({
  addChannel: vi.fn(),
  removeChannel: vi.fn(),
  testChannel: vi.fn(),
}));
vi.mock('@/lib/alert-device-actions', () => ({ addDevice: vi.fn(), removeDevice: vi.fn() }));
vi.mock('@/lib/alert-actions', () => ({ changeAlert: vi.fn(), saveRule: vi.fn() }));
vi.mock('@/lib/alert-push', () => ({ subscribeToAlerts: vi.fn() }));

const props = { apps: ['agenda', 'boutique'], roles, users: ['lea@exemple.fr'], channels };

beforeEach(() => {
  localStorage.clear();
  vi.mocked(saveRule).mockResolvedValue({ saved: true });
});

test('une règle se compose en répondant à quelques questions, et se relit avant de partir', async () => {
  render(<RuleForm {...props} />);
  await userEvent.type(screen.getByLabelText('Nom'), 'Astreinte boutique');
  await userEvent.click(screen.getByRole('radio', { name: /^Critique/ }));
  // Le choix des apps n'apparaît que s'il sert.
  expect(screen.queryByRole('checkbox', { name: 'boutique' })).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /^Seulement/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'boutique' }));
  await userEvent.selectOptions(screen.getByLabelText('Quand prévenir ?'), 'Après 30 minutes sans prise en charge');
  await userEvent.selectOptions(screen.getByLabelText('Relancer ?'), 'Toutes les 15 minutes');
  expect(screen.queryByRole('checkbox', { name: /^Par email/ })).toBeNull();
  await userEvent.click(screen.getByRole('checkbox', { name: /^Support/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /^Par push/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /^Astreinte/ }));

  const summary = screen.getAllByRole('definition').map((d) => d.textContent);
  expect(summary).toEqual([
    'Critique',
    'boutique',
    'Support, par email. Salon : Astreinte',
    'Après 30 minutes sans prise en charge, puis toutes les 15 minutes',
  ]);
  await click('Créer la règle');
  expect(saveRule).toHaveBeenCalledWith(undefined, {
    name: 'Astreinte boutique',
    active: true,
    level: 'critical',
    everywhere: false,
    service: false,
    apps: ['boutique'],
    afterMinutes: 30,
    repeatMinutes: 15,
    roles: ['r1'],
    users: [],
    byEmail: true,
    byPush: false,
    channels: ['c1'],
  });
});

test("après l'enregistrement, les listes gardent leur choix", async () => {
  const rule: AlertRule = {
    id: 'x',
    name: 'Règle',
    active: true,
    level: 'warn',
    everywhere: true,
    service: true,
    apps: [],
    afterMinutes: 60,
    repeatMinutes: 240,
    roles: [],
    users: ['lea@exemple.fr'],
    byEmail: true,
    byPush: true,
    channels: [],
  };
  render(<RuleForm {...props} rule={rule} />);
  await click('Enregistrer');
  expect(await screen.findByText('Enregistré.')).toBeTruthy();
  expect(vi.mocked(saveRule).mock.calls[0][1]).not.toHaveProperty('id');
  expect(screen.getByLabelText<HTMLSelectElement>('Quand prévenir ?').value).toBe('60');
  expect(screen.getByLabelText<HTMLSelectElement>('Relancer ?').value).toBe('240');
});
