import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { previewMessage } from '@/lib/message-actions';
import type { Preview } from '@/lib/types';

export const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const saveButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Enregistrer' });
/** Changer les propriétés pendant un enregistrement perdrait parfois la mise à jour. */
export const finished = () => waitFor(() => expect(saveButton().disabled).toBe(false));
export const props = {
  app: 'boutique',
  sender: 'Ma Boutique',
  hours: { from: '08:00', to: '18:00' },
  canUnsubscribe: true,
};

/** L'API répond avec cet aperçu. */
export const shown = (preview: Partial<Preview>) =>
  vi.mocked(previewMessage).mockResolvedValue({
    ok: true,
    data: { email: null, push: null, inbox: null, ...preview },
  });
