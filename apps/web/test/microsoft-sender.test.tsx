import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { SenderForm } from '@/app/(admin)/apps/[id]/settings/sender-form';
import { ChannelPanels } from '@/components/channel-panels';
import { SendTable } from '@/components/send-table';
import { daysLeft } from '@/lib/microsoft';
import { updateSender } from '@/lib/sender-actions';
import type { Stats, Totals } from '@/lib/types';
import { app, send } from './fixtures';
import { click } from './microsoft-setup';

vi.mock('@/lib/sender-actions', () => ({ updateSender: vi.fn() }));
vi.mock('@/lib/microsoft-actions', () => ({
  saveRegistration: vi.fn(),
  removeRegistration: vi.fn(),
  sendTestMail: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

test("l'expéditeur d'une app ne propose Microsoft que si le service y est relié", async () => {
  vi.mocked(updateSender).mockResolvedValue({ saved: true });
  const { unmount } = render(<SenderForm {...app} />);
  expect(screen.queryByRole('radio')).toBeNull();
  unmount();

  render(<SenderForm {...app} microsoft />);
  expect(screen.getByText(/authentifié dans SendGrid/)).toBeTruthy();
  await userEvent.click(screen.getByLabelText(/^Depuis une boîte Microsoft 365/));
  expect(screen.getByText(/parmi les adresses Microsoft 365 ouvertes/)).toBeTruthy();
  await click('Enregistrer');
  expect(vi.mocked(updateSender).mock.lastCall?.slice(0, 2)).toEqual(['boutique', 'microsoft']);
  expect(await screen.findByText('Enregistré.')).toBeTruthy();
  // React vide le formulaire après coup : le choix doit rester.
  expect(screen.getByLabelText<HTMLInputElement>(/^Depuis une boîte Microsoft 365/).checked).toBe(true);
});

test('le journal dit de quelle boîte part un email', () => {
  const mail = { ...send, via: 'microsoft' as const, sender: 'lea@dvgroup.fr' };
  render(<SendTable sends={[mail]} timezone="Europe/Paris" label="Journal" />);
  expect(screen.getByText(/^de.lea@dvgroup\.fr$/)).toBeTruthy();
  expect(screen.getByText(/^Parti en 2.s, par Microsoft 365$/)).toBeTruthy();
});

test('un email sans suivi ne passe pas pour un email sans nouvelles', () => {
  const totals = { email: 100, microsoft: 30, backup: 0, delivered: 65, rejected: 1, push: 0, skipped: 0, inbox: 0, opened: 0, clicked: 0, complained: 0 } as Totals;
  render(<ChannelPanels {...({ totals, tracking: true, devices: { total: 0, users: 0 }, delays: [] } as unknown as Stats)} />);
  const value = (label: string) =>
    screen.getByText(label).closest('li, div, tr')?.textContent?.replace(/\s/g, ' ');
  expect(value('Par Microsoft 365')).toContain('30');
  expect(value('Sans nouvelles')).toMatch(/Sans nouvelles\D*4\b/);
  expect(screen.queryByText('Par le secours')).toBeNull();
});

test('compte les jours d’un secret selon le calendrier de l’entreprise', () => {
  const late = new Date('2026-12-25T23:30:00Z'); // déjà le 26 à Paris
  expect(daysLeft('2026-12-27', 'Europe/Paris', late)).toBe(1);
  expect(daysLeft('2026-12-27', 'UTC', late)).toBe(2);
  expect(daysLeft('2026-12-25', 'Europe/Paris', late)).toBe(-1);
});
