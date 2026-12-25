import { Link } from '@/components/link';
import { type Params, type Period, withQuery } from '@/lib/period';

interface Props {
  path: string;
  keep: Params;
  period: Period;
  /** On ne lit plus les plus récents. */
  before?: string;
  next: string | null;
}

export function LogPages({ path, keep, period, before, next }: Props) {
  if (!before && !next) return null;
  return (
    <nav className="pages" aria-label="Pages du journal">
      {before && (
        <Link href={withQuery(path, { ...keep, ...period })}>Les plus récents</Link>
      )}
      {next && (
        <Link
          href={withQuery(path, { ...keep, ...period, before: next })}
        >
          Les 50 suivants
        </Link>
      )}
    </nav>
  );
}
