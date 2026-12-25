import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AlertChannel, Role } from '@/lib/types';

export const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
export const roles: Role[] = [
  { id: 'r1', name: 'Support', admin: false, permissions: [], users: ['lea@exemple.fr'] },
];
export const channels: AlertChannel[] = [
  { id: 'c1', name: 'Astreinte', kind: 'teams', host: 'x.fr', lastAt: null, lastError: null },
];
