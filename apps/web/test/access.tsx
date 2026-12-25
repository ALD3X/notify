import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Permission, Right, Role } from '@/lib/types';

export const on = (app: string | null, ...rights: Right[]): Permission => ({
  app,
  read: rights.includes('read'),
  write: rights.includes('write'),
  delete: rights.includes('delete'),
});
export const roles: Role[] = [
  { id: 'r1', name: 'Administrateur', admin: true, permissions: [], users: [] },
  { id: 'r2', name: 'Support', admin: false, permissions: [on('boutique', 'read')], users: [] },
  { id: 'r3', name: 'Ménage', admin: false, permissions: [on('boutique', 'read', 'delete')], users: [] },
];
export const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
export const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
