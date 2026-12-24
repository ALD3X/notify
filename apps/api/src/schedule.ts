import { timezone } from './config.js';

const zone = () => `'${timezone().replaceAll("'", "''")}'`;

/**
 * SQL : l'instant `at` si l'app (alias a) envoie à cette heure-là, sinon sa prochaine ouverture.
 * Postgres tient compte des changements d'heure.
 */
export const opening = (at: string) => {
  const local = `(${at} AT TIME ZONE ${zone()})`;
  return `CASE
    WHEN a.opens_at IS NULL OR ${local}::time >= a.opens_at AND ${local}::time < a.closes_at THEN ${at}
    ELSE (${local}::date + (${local}::time >= a.opens_at)::int + a.opens_at) AT TIME ZONE ${zone()}
  END`;
};

/** SQL : quand un message (alias n) déjà enregistré peut partir, avec les horaires actuels. */
export const NEXT_DUE = () =>
  `GREATEST(n.send_at, CASE WHEN n.anytime THEN now() ELSE ${opening('GREATEST(now(), n.send_at)')} END)`;

/** SQL : depuis quand un message (alias n) pourrait être parti. */
export const READY_SINCE = 'GREATEST(n.created_at, n.due_at, n.queued_at)';

/** SQL : le message (alias n) attend une date ou l'ouverture des envois. */
export const PLANNED = "(n.status = 'queued' AND n.due_at > now())";
