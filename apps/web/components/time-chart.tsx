'use client';

import { type KeyboardEvent, type PointerEvent, useState } from 'react';
import { formatCount } from '@/lib/format';
import { formatPoint, formatTick } from '@/lib/format-date';
import type { Bucket, Point } from '@/lib/types';

type Series = 'email' | 'push' | 'failed';

const names: Record<Series, string> = {
  email: 'Email',
  push: 'Push',
  failed: 'Échecs',
};

/** Plus petit maximum d'axe « rond » dont la moitié est aussi un entier. */
function axisMax(value: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  const steps = [1, 2, 3, 4, 5, 6, 8, 10].map((s) => s * unit);
  return steps.find((max) => max >= value && max % 2 === 0) ?? 10 * unit;
}

/** Les points datés sous l'axe : des heures rondes, ou des jours en partant du dernier. */
function hasTick(points: Point[], i: number, bucket: Bucket) {
  const { at } = points[i];
  if (bucket === 'minute') return Number(at.slice(14)) % 15 === 0;
  if (bucket === 'hour') return Number(at.slice(11, 13)) % (points.length > 24 ? 12 : 4) === 0;
  const step = points.length > 60 ? 15 : points.length > 31 ? 9 : points.length > 10 ? 7 : 2;
  return (points.length - 1 - i) % step === 0;
}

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
        {active !== null && (
          <div
            className="tooltip"
            style={{ left: `${position}%`, translate: `-${position}% 0` }}
          >
            <p>{formatPoint(shown.at, bucket)}</p>
            <dl>
              {(['email', 'push', 'failed'] as const).map((key) => (
                <div key={key}>
                  <dt className={`key-${key}`}>{names[key]}</dt>
                  <dd>{formatCount(shown[key])}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
      {axis && (
        <div className="dates" aria-hidden>
          {points.map(
            (p, i) =>
              hasTick(points, i, bucket) && (
                <span
                  key={p.at}
                  data-edge={i === last ? 'end' : i === 0 ? 'start' : undefined}
                  style={{ left: `${((i + 0.5) / points.length) * 100}%` }}
                >
                  {formatTick(p.at, bucket, points.length > 24)}
                </span>
              ),
          )}
        </div>
      )}
    </div>
  );
}
