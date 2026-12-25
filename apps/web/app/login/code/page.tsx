import type { Metadata } from 'next';
import { Link } from '@/components/link';
import { CodeForm } from './code-form';

export const metadata: Metadata = { title: 'Code de connexion' };

export default function LoginCodePage() {
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>Entrez votre code</h1>
        <p>
          Il s&apos;affiche dans votre application d&apos;authentification, et change toutes les 30
          secondes.
        </p>
        <CodeForm />
        <p className="other-way">
          <Link href="/login?compte=local">Changer de compte</Link>
        </p>
      </section>
    </main>
  );
}
