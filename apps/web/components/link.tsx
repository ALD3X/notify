import NextLink from 'next/link';
import type { ComponentProps } from 'react';
import { PageProgress } from '@/components/page-progress';

/**
 * Sans préchargement : sinon, chaque mise à jour en temps réel relancerait une requête
 * par lien visible.
 */
export function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={false} {...props}>
      {children}
      <PageProgress />
    </NextLink>
  );
}
