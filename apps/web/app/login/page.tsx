import type { Metadata } from 'next';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Connexion' };

export default function LoginPage() {
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>Connectez-vous</h1>
        <p>Les statistiques, les accès et les messages de vos apps.</p>
        <LoginForm />
      </section>
    </main>
  );
}
