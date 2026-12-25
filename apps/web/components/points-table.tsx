import { Table } from '@/components/table';
import { formatCount } from '@/lib/format';
import { bucketName, formatPoint } from '@/lib/format-date';
import type { Bucket, Point } from '@/lib/types';

interface Props {
  points: Point[];
  bucket: Bucket;
}

/** Les chiffres du graphique, pour qui préfère les lire. */
export function PointsTable({ points, bucket }: Props) {
  const by = bucketName[bucket];
  return (
    <details>
      <summary>Afficher les chiffres</summary>
      <Table label={`Chiffres par ${by}`}>
        <thead>
          <tr>
            <th>{by.charAt(0).toUpperCase() + by.slice(1)}</th>
            <th className="num">Email</th>
            <th className="num">Push</th>
            <th className="num">Échecs</th>
          </tr>
        </thead>
        <tbody>
          {points.toReversed().map((p) => (
            <tr key={p.at}>
              <td>{formatPoint(p.at, bucket)}</td>
              <td className="num">{formatCount(p.email)}</td>
              <td className="num">{formatCount(p.push)}</td>
              <td className="num">{formatCount(p.failed)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </details>
  );
}
