import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { Devices } from '@/app/(admin)/account/devices';
import { RuleForm } from '@/app/(admin)/alerts/rules/rule-form';
import { Channels } from '@/app/(admin)/alerts/settings/channels';
import { AlertActions } from '@/components/alert-actions';
import { changeAlert, saveRule } from '@/lib/alert-actions';
import { addChannel, testChannel } from '@/lib/alert-channel-actions';
import { addDevice } from '@/lib/alert-device-actions';
import { subscribeToAlerts } from '@/lib/alert-push';
import type { Alert, AlertChannel, AlertRule, Role } from '@/lib/types';

vi.mock('@/lib/alert-channel-actions', () => ({
  addChannel: vi.fn(),
  removeChannel: vi.fn(),
  testChannel: vi.fn(),
}));
vi.mock('@/lib/alert-device-actions', () => ({ addDevice: vi.fn(), removeDevice: vi.fn() }));
vi.mock('@/lib/alert-actions', () => ({ changeAlert: vi.fn(), saveRule: vi.fn() }));
vi.mock('@/lib/alert-push', () => ({ subscribeToAlerts: vi.fn() }));

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const roles: Role[] = [
  { id: 'r1', name: 'Support', admin: false, permissions: [], users: ['lea@exemple.fr'] },
];
const channels: AlertChannel[] = [
  { id: 'c1', name: 'Astreinte', kind: 'teams', host: 'x.fr', lastAt: null, lastError: null },
];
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

test('prendre en charge ou résoudre dépend des droits et du moment', async () => {
  const alert = { id: 'a1', level: 'error', title: 'Panne', canChange: true } as Alert;
  const names = () => screen.queryAllByRole('button').map((b) => b.textContent);
  const { rerender } = render(<AlertActions alert={alert} />);
  expect(names()).toEqual(['Prendre en charge', 'Résoudre']);
  vi.mocked(changeAlert).mockResolvedValue({ error: 'Trop tard.' });
  await click('Prendre en charge : Panne');
  expect(changeAlert).toHaveBeenCalledWith('a1', 'acknowledge');
  expect((await screen.findByRole('alert')).textContent).toBe('Trop tard.');

  rerender(<AlertActions alert={{ ...alert, acknowledgedAt: '2026-12-24T10:00:00Z' }} />);
  expect(names()).toEqual(['Résoudre']);
  rerender(<AlertActions alert={{ ...alert, level: 'log' }} />);
  expect(names()).toEqual(['Résoudre']);
  rerender(<AlertActions alert={{ ...alert, canChange: false }} />);
  expect(names()).toEqual([]);
  rerender(<AlertActions alert={{ ...alert, resolvedAt: '2026-12-24T10:00:00Z' }} />);
  expect(names()).toEqual([]);
});

test("un salon refusé garde la saisie, et un essai raté dit pourquoi", async () => {
  vi.mocked(addChannel).mockResolvedValue({ error: 'Adresse invalide.' });
  vi.mocked(testChannel).mockResolvedValue({ error: 'x.fr a répondu 404' });
  render(<Channels channels={channels} canAdd />);
  await userEvent.selectOptions(screen.getByLabelText('Outil'), 'Slack');
  await userEvent.type(screen.getByLabelText('Nom'), 'Dev');
  await userEvent.type(screen.getByLabelText('Adresse'), 'https://hooks.exemple.fr/x');
  await click('Ajouter');
  expect(await screen.findByText('Adresse invalide.')).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>('Outil').value).toBe('slack');
  expect(screen.getByLabelText<HTMLInputElement>('Nom').value).toBe('Dev');

  await click('Envoyer un essai à Astreinte');
  const row = screen.getByText('Astreinte').closest('li')!;
  expect(await within(row).findByText('x.fr a répondu 404')).toBeTruthy();
});

test("ajoute cet appareil d'un clic, et le reconnaît ensuite", async () => {
  const device = { name: 'Chrome sur Mac', endpoint: 'e', p256dh: 'p', auth: 'a' };
  vi.mocked(subscribeToAlerts).mockRejectedValueOnce(new Error('Notifications bloquées.'));
  vi.mocked(subscribeToAlerts).mockResolvedValue(device);
  vi.mocked(addDevice).mockResolvedValue({ ok: true, data: { id: 'd1' } });
  const { rerender } = render(<Devices publicKey="clé" devices={[]} />);
  await click('Recevoir les alertes sur cet appareil');
  expect(await screen.findByText('Notifications bloquées.')).toBeTruthy();
  expect(addDevice).not.toHaveBeenCalled();

  await click('Recevoir les alertes sur cet appareil');
  expect(addDevice).toHaveBeenCalledWith(device);
  rerender(<Devices publicKey="clé" devices={[{ id: 'd1', name: 'Chrome sur Mac', added: '24 déc.' }]} />);
  expect(await screen.findByText('Cet appareil')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Recevoir/ })).toBeNull();
});
