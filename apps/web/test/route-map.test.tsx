import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { RouteMap } from '@/components/route-map';
import { routes } from '@/components/routes';
import type { Stats } from '@/lib/types';

type Event = Stats['events'][number];

const event = (values: Partial<Event>) =>
  ({
    app: 'boutique',
    event: 'order.paid',
    channel: 'email',
    sent: 0,
    failed: 0,
    skipped: 0,
    delivered: 0,
    rejected: 0,
    ...values,
  }) as Event;

test('chaque message du trajet arrive quelque part', () => {
  const { first, second } = routes(
    [
      event({ sent: 10, delivered: 7, rejected: 1, failed: 2 }),
      event({ channel: 'push', sent: 5, skipped: 3 }),
      event({ channel: 'inbox', sent: 40 }),
    ],
    (e) => e.app,
  );
  const total = (links: { value: number }[]) => links.reduce((sum, { value }) => sum + value, 0);
  expect(total(first)).toBe(20);
  expect(total(second)).toBe(20);
  expect(second.find(({ to, channel }) => to === 'Partis' && channel === 'email')?.value).toBe(2);
});

test('les plus petits départs sont réunis', () => {
  const events = Array.from({ length: 9 }, (_, i) => event({ event: `e${i}`, sent: 9 - i }));
  const { sources, first } = routes(events, (e) => e.event);
  expect(sources).toEqual(['e0', 'e1', 'e2', 'e3', 'e4', 'Les autres']);
  expect(first.find(({ from }) => from === 'Les autres')?.value).toBe(4 + 3 + 2 + 1);
});

test('le schéma se lit aussi sans le voir, et disparaît sans envoi', () => {
  const { container, rerender } = render(
    <RouteMap events={[event({ sent: 3, delivered: 3, failed: 1 })]} />,
  );
  expect(screen.getByRole('img', { name: '4 messages. Livrés 3, Échecs 1.' })).toBeTruthy();
  rerender(<RouteMap events={[]} />);
  expect(container.innerHTML).toBe('');
});
