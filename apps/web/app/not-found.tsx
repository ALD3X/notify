import { Link } from '@/components/link';

export default function NotFound() {
  return (
    <main className="message">
      <h1>Cette page n&apos;existe pas.</h1>
      <p>
        <Link href="/">Voir toutes les apps</Link>
      </p>
    </main>
  );
}
