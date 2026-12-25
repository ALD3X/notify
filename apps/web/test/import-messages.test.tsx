import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ImportMessages } from '@/app/(admin)/apps/[id]/copy-messages/import-messages';
import { compareMessages, importMessages } from '@/lib/message-actions';

vi.mock('@/lib/message-actions', () => ({ compareMessages: vi.fn(), importMessages: vi.fn() }));

const drop = (content: string) =>
  userEvent.upload(
    screen.getByLabelText(/^Choisissez le fichier exporté/),
    new File([content], 'boutique-messages.json', { type: 'application/json' }),
  );
const box = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const comparison = {
  from: 'boutique',
  messages: [
    { event: 'neuf', state: 'new' as const, changes: [] },
    { event: 'change', state: 'changed' as const, changes: ['push'] },
    { event: 'pareil', state: 'same' as const, changes: [] },
  ],
  others: ['ici-seulement'],
  style: true,
};

test('montre les différences, puis importe ce qui est coché', async () => {
  vi.mocked(compareMessages).mockResolvedValue({ ok: true, data: comparison });
  vi.mocked(importMessages).mockResolvedValue({ ok: true, data: { count: 1 } });
  render(<ImportMessages app="boutique" />);
  await drop('{ "type": "notify-messages" }');
  expect(await screen.findByText('Nouveau')).toBeTruthy();
  expect([box('neuf').checked, box('change').checked, box('pareil').checked]).toEqual([true, true, false]);
  expect(box('pareil').disabled).toBe(true);
  expect(screen.getByText(/restent tels quels : ici-seulement\./)).toBeTruthy();
  expect(importMessages).not.toHaveBeenCalled();

  await userEvent.click(box('neuf'));
  await userEvent.click(box('Habillage des emails'));
  await userEvent.click(screen.getByRole('button', { name: /^Importer 1.message$/ }));
  expect(importMessages).toHaveBeenCalledWith(
    'boutique',
    { type: 'notify-messages' },
    { events: ['change'], style: false },
  );
  expect(await screen.findByText(/^1.message importé\.$/)).toBeTruthy();
  expect(screen.queryByText('Nouveau')).toBeNull();
});

test("un autre fichier est refusé, et une autre app est signalée", async () => {
  render(<ImportMessages app="boutique" />);
  await drop('<html>');
  expect(await screen.findByText("Ce fichier n'est pas un export de messages.")).toBeTruthy();
  expect(compareMessages).not.toHaveBeenCalled();

  vi.mocked(compareMessages).mockResolvedValue({ ok: true, data: { ...comparison, from: 'agenda' } });
  await drop('{}');
  expect(await screen.findByText(/vient d'une autre app : agenda/)).toBeTruthy();
  expect(screen.queryByText("Ce fichier n'est pas un export de messages.")).toBeNull();
});
