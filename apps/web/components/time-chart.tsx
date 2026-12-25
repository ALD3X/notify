'use client';

import { type KeyboardEvent, type PointerEvent, useState } from 'react';
import { ChartDates } from '@/components/chart-dates';
import { axisMax, type Series } from '@/components/chart-scale';
import { ChartTooltip } from '@/components/chart-tooltip';
import { formatCount } from '@/lib/format';
import { formatPoint } from '@/lib/format-date';
import type { Bucket, Point } from '@/lib/types';

interface Props {
  points: Point[];
  bucket: Bucket;
  /** Séries empilées, de bas en haut. */
  series: Series[];
  label: string;
  /** Affiche l'échelle et les dates. Sans axe, le graphique tient dans une ligne. */
  axis?: boolean;
  /** Signale sous la barre les moments où il y a eu des échecs. */
  markFailures?: boolean;
}

export function TimeChart({ points, bucket, series, label, axis, markFailures }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const last = points.length - 1;
  const highest = Math.max(
    ...points.map((p) => series.reduce((sum, key) => sum + p[key], 0)),
  );
  const max = axis ? axisMax(highest) : Math.max(highest, 1);

  function follow(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const index = Math.floor(((e.clientX - box.left) / box.width) * points.length);
    setActive(Math.min(last, Math.max(0, index)));
  }

  function move(e: KeyboardEvent) {
    const from = active ?? last;
    const target = {
      ArrowLeft: Math.max(0, from - 1),
      ArrowRight: Math.min(last, from + 1),
      Home: 0,
      End: last,
    }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    setActive(target);
  }

  const shown = points[Math.min(active ?? last, last)];
  const position = (((active ?? last) + 0.5) / points.length) * 100;

  return (
    <div className={axis ? 'chart chart-axis' : 'chart'}>
      {axis && (
        <div className="scale" aria-hidden>
          {[max, max / 2, 0].map((tick) => (
            <span key={tick}>{formatCount(tick)}</span>
          ))}
        </div>
      )}
      <div
        className="plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={active ?? last}
        aria-valuetext={`${formatPoint(shown.at, bucket)} : ${shown.email} email, ${shown.push} push, ${shown.failed} échecs`}
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
        onFocus={() => setActive((current) => current ?? last)}
        onBlur={() => setActive(null)}
        onKeyDown={move}
      >
        {points.map((p, i) => (
          <div key={p.at} className="point" data-active={i === active || undefined}>
            <div className="stack">
              {series.map(
                (key) =>
                  p[key] > 0 && (
                    <i
                      key={key}
                      className={key}
                      style={{ height: `${(p[key] / max) * 100}%` }}
                    />
                  ),
              )}
            </div>
            {markFailures && <b data-on={p.failed > 0 || undefined} />}
          </div>
        ))}
        {active !== null && <ChartTooltip point={shown} bucket={bucket} position={position} />}
      </div>
      {axis && <ChartDates points={points} bucket={bucket} />}
    </div>
  );
}
