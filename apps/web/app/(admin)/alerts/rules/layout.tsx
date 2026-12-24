import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { getSession } from '@/lib/api';

export default async function RulesLayout({ children }: { children: ReactNode }) {
  if (!(await getSession()).admin) notFound();
  return children;
}
