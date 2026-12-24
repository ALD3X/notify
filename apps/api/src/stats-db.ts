/**
 * Connexions Postgres réservées aux KPI : un dashboard ouvert en temps réel ne prend
 * jamais celles qui servent à recevoir et à envoyer les messages.
 */
export const STATS_DB = Symbol('STATS_DB');
