import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { StyleEditor } from '@/app/(admin)/apps/[id]/settings/style/style-editor';
import { previewMessage, saveStyle } from '@/lib/message-actions';
import { app } from './fixtures';

vi.mock('@/lib/message-actions', () => ({ previewMessage: vi.fn(), saveStyle: vi.fn() }));

beforeEach(() => {
  vi.mocked(previewMessage).mockResolvedValue({ ok: true, data: { email: null, push: null, inbox: null } });
  vi.mocked(saveStyle).mockResolvedValue({ ok: true, data: null });
});

const editor = (style = app.style) =>
  render(<StyleEditor app="boutique" sender="Boutique" style={style} />);
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const drop = (label: string, content: string) =>
  userEvent.upload(
    screen.getByLabelText(new RegExp(`^${label}`)),
    new File([content], 'logo.png', { type: 'image/png' }),
  );

test('un logo choisi se voit dans l’aperçu, puis s’enregistre', async () => {
  editor();
  await drop('Choisissez un logo', 'logo');
  await vi.waitFor(() =>
    expect(vi.mocked(previewMessage).mock.lastCall?.[1].style?.logo).toBe(btoa('logo')),
  );
  fireEvent.change(screen.getByLabelText('Adresse du site (facultatif)'), {
    target: { value: ' https://boutique.fr ' },
  });
  await click('Enregistrer');
  expect(saveStyle).toHaveBeenCalledWith('boutique', {
    color: '#17223e',
    footer: '',
    siteUrl: 'https://boutique.fr',
    replyTo: null,
    logo: btoa('logo'),
  });
  expect(await screen.findByText('Enregistré.')).toBeTruthy();
});

test('un logo trop lourd est refusé avant de partir', async () => {
  editor();
  await drop('Choisissez un logo', 'x'.repeat(100_001));
  expect(await screen.findByText(/pèse 100 Ko au plus/)).toBeTruthy();
  await click('Enregistrer');
  expect(vi.mocked(saveStyle).mock.lastCall?.[1]).not.toHaveProperty('logo');
});

test('le logo en place se garde, ou se retire', async () => {
  editor({ ...app.style, logo: true });
  await click('Enregistrer');
  expect(vi.mocked(saveStyle).mock.lastCall?.[1]).not.toHaveProperty('logo');
  await click('Retirer le logo');
  await click('Enregistrer');
  expect(vi.mocked(saveStyle).mock.lastCall?.[1]).toMatchObject({ logo: null });
});
