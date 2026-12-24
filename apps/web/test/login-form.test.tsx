import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { LoginForm } from '@/app/login/login-form';
import { login } from '@/lib/session-actions';

vi.mock('@/lib/session-actions', () => ({ login: vi.fn() }));

test("après un échec, affiche l'erreur et garde l'email, pas le mot de passe", async () => {
  vi.mocked(login).mockImplementation(async (_previous, form) => ({
    error: 'Email ou mot de passe incorrect.',
    email: String(form.get('email')),
  }));
  const user = userEvent.setup();
  render(<LoginForm />);
  const email = screen.getByLabelText<HTMLInputElement>('Email');
  const password = screen.getByLabelText<HTMLInputElement>('Mot de passe');
  await user.type(email, 'lea@exemple.fr');
  await user.type(password, 'faux');
  await user.click(screen.getByRole('button', { name: 'Se connecter' }));

  await screen.findByText('Email ou mot de passe incorrect.');
  expect(email.value).toBe('lea@exemple.fr');
  expect(password.value).toBe('');
});
