import { FormError } from '@/components/form';
import { Link } from '@/components/link';

/** Une erreur, et parfois la page où la régler. */
export function FailureMessage({ failure }: { failure?: { error: string; link?: string } }) {
  return (
    <FormError>
      {failure?.error}{' '}
      {failure?.link && <Link href={failure.link}>Ouvrir ce réglage</Link>}
    </FormError>
  );
}
