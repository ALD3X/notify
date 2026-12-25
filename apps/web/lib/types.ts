/** inbox : la cloche, dans l'app elle-même. */
export type Channel = 'email' | 'push' | 'inbox';

export type Right = 'read' | 'write' | 'delete';

/** Ce que la personne connectée peut faire d'une app, en plus de la lire. */
export interface Rights {
  write: boolean;
  delete: boolean;
}

export interface App {
  id: string;
  /** Ses envois sont suspendus. */
  paused: boolean;
  rights: Rights;
}

/** Ce que propose la page de connexion. */
export interface LoginOptions {
  /** Le nom du compte d'entreprise, comme Microsoft. null s'il n'y en a pas. */
  sso: string | null;
  /** Faux si l'entreprise impose son compte. */
  passwords: boolean;
}

export interface Session extends LoginOptions {
  email: string;
  /** Cette personne se sert d'un mot de passe. */
  password: boolean;
  /** Peut gérer les personnes et les rôles. */
  admin: boolean;
  createApps: boolean;
  timezone: string;
  /** La double authentification de son compte local. */
  twoFactor: {
    on: boolean;
    codesLeft: number;
    /** Un administrateur l'impose à cette personne. */
    required: boolean;
    /** Rien ne s'ouvre avant qu'elle l'ait activée. */
    mustEnroll: boolean;
  };
  /** Alertes ouvertes que personne n'a prises en charge. */
  waitingAlerts: number;
}

export interface Permission extends Record<Right, boolean> {
  /** null = toutes les apps, y compris les prochaines. */
  app: string | null;
}

export interface RoleInput {
  name: string;
  /** Donne tous les droits, et la gestion des personnes et des rôles. */
  admin: boolean;
  permissions: Permission[];
}

export interface Role extends RoleInput {
  id: string;
  users: string[];
}

export interface User {
  email: string;
  /** Les identifiants de ses rôles. */
  roles: string[];
  /** Parmi ses rôles, ceux que lui donne un groupe de l'entreprise. */
  groupRoles: string[];
  twoFactor: boolean;
  /** Faux tant que la personne n'est jamais venue. */
  active: boolean;
  /** Se connecte avec le compte de l'entreprise. */
  sso: boolean;
  invitedUntil: string | null;
  lastLoginAt: string | null;
}

export interface HistoryEntry {
  id: string;
  at: string;
  email: string;
  action: string;
  app: string | null;
  target: string | null;
  detail: string | null;
}

/** Une valeur du graphique. at = heure locale, AAAA-MM-JJTHH:MM. */
export interface Point {
  at: string;
  email: number;
  push: number;
  failed: number;
}

export type Bucket = 'minute' | 'hour' | 'day' | 'week';

/** Suivi des emails par SendGrid. Reste à zéro tant que son webhook n'est pas branché. */
interface Tracking {
  /** Partis par Microsoft 365 et par le serveur de secours, qui ne donnent pas de nouvelles. */
  microsoft: number;
  backup: number;
  delivered: number;
  opened: number;
  clicked: number;
  rejected: number;
  complained: number;
}

export interface Totals extends Tracking {
  email: number;
  push: number;
  /** Affichés dans la cloche, et lus. Rien n'est envoyé : ils ne comptent pas ailleurs. */
  inbox: number;
  read: number;
  failed: number;
  skipped: number;
  /** Partis après au moins un échec. */
  retried: number;
  users: number;
  /** Délais en secondes entre la demande de l'app et l'envoi. */
  median: number | null;
  p95: number | null;
}

export interface AppStats {
  id: string;
  firebaseProject: string | null;
  totals: Totals | null;
  previous: Totals | null;
  series: Point[];
}

export interface EventStats extends Tracking {
  app: string;
  event: string;
  channel: Channel;
  sent: number;
  previousSent: number;
  failed: number;
  skipped: number;
  refused: number;
  queued: number;
  /** Lus dans la cloche. */
  read: number;
  median: number | null;
  last: string;
}

/** Échecs du service (failed) et emails rejetés après leur départ (rejected). */
export interface Cause {
  app: string;
  event: string;
  channel: Channel;
  kind: 'failed' | 'rejected';
  cause: string | null;
  count: number;
  users: number;
  last: string;
}

export interface TopUser {
  app: string;
  userId: string;
  email: number;
  push: number;
  last: string;
}

/**
 * grouped : réuni avec d'autres dans un seul message. skipped : aucun appareil à joindre. refused : la personne n'en veut pas. canceled :
 * abandonné, périmé ou effacé avant de partir.
 */
export type SendStatus =
  | 'queued'
  | 'sent'
  | 'grouped'
  | 'skipped'
  | 'refused'
  | 'failed'
  | 'canceled';

/** Une ligne du journal. Le contenu du message n'y figure pas. */
export interface Send {
  id: string;
  app: string;
  event: string;
  channel: Channel;
  userId: string;
  recipient: string | null;
  status: SendStatus;
  error: string | null;
  attempts: number;
  createdAt: string;
  /** Quand une personne l'a renvoyé, après un échec. */
  queuedAt: string | null;
  /** Date d'envoi demandée par l'app. */
  sendAt: string | null;
  /** Quand il peut partir, d'après cette date et les horaires de l'app. */
  dueAt: string | null;
  /** Attend encore cette date. */
  planned: boolean;
  sentAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  complainedAt: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  /** Lu dans la cloche. */
  readAt: string | null;
  /** smtp : parti par le serveur de secours, et error dit pourquoi. null : par SendGrid. */
  via: 'smtp' | 'microsoft' | null;
  /** La boîte Microsoft 365 que l'app a choisie, au lieu de son expéditeur. */
  sender: string | null;
  /** Il attend ceux qui le suivent, pour partir en un seul message. */
  groupable: boolean;
  /** Le nombre de messages qu'il réunit. */
  groupCount: number | null;
  /** Les noms de ses pièces jointes. */
  files: string[] | null;
  /** En échec, avec un contenu qui existe encore. */
  resendable: boolean;
}

export interface Stats {
  /** Quand les chiffres ont été lus. */
  at: string;
  timezone: string;
  period: { from: string; to: string; bucket: Bucket };
  tracking: boolean;
  totals: Totals | null;
  previous: Totals | null;
  apps: AppStats[];
  events: EventStats[];
  hours: { weekday: number; hour: number; count: number }[];
  /** Envois partis en moins de 1 s, 5 s, 30 s, 5 min, puis au-delà. */
  delays: number[];
  causes: Cause[];
  users: TopUser[];
  queue: {
    waiting: number;
    retrying: number;
    oldest: string | null;
    /** Ceux qui attendent une date ou l'ouverture des envois, et le premier à partir. */
    planned: number;
    next: string | null;
  };
  devices: { total: number; users: number };
  recent: Send[];
}

export interface ApiKey {
  id: string;
  name: string;
  /** Début de la clé, vide pour les plus anciennes. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** title = objet de l'email ou titre du push. */
export interface Content {
  title: string;
  body: string;
}

/** text : du texte simple, habillé par le service. html : envoyé tel quel. */
export type Format = 'text' | 'html';

export interface EmailInput extends Content {
  format: Format;
  /** Le texte du bouton qui ouvre la page du message. */
  button: string | null;
}

/** Réunit les messages qui se suivent de près. */
export interface Group {
  /** Le temps pendant lequel le premier attend les suivants. */
  minutes: number;
  /** Le titre de l'ensemble, qui connaît {{nombre}}. */
  title: string;
}

export interface MessageInput {
  /** Part à toute heure, même en dehors des horaires de l'app. */
  anytime: boolean;
  /** La page à ouvrir : /commandes/{{numero}}, ou une adresse complète. */
  link: string | null;
  /** Le nom sous lequel une personne peut le refuser. null : il part toujours. */
  label: string | null;
  group: Group | null;
  email: EmailInput | null;
  push: Content | null;
  /** Dans la cloche de l'app. */
  inbox: Content | null;
}

/** Un état passé d'un message. */
export interface Version {
  id: string;
  savedAt: string;
  /** null : l'état d'avant la première version gardée. */
  savedBy: string | null;
  /** Ce qui a changé depuis la version précédente. */
  changes: string[];
}

/** Un message qu'une personne peut refuser, et ce qu'elle a choisi. */
export interface Preference {
  event: string;
  label: string;
  /** true : elle le reçoit. Un canal absent n'est pas utilisé par ce message. */
  channels: Partial<Record<Channel, boolean>>;
}

/** Des messages à passer d'un environnement à l'autre. Seule l'API en lit le contenu. */
export interface MessagesFile {
  type: string;
}

/** Ce que changerait l'import d'un fichier. */
export interface Comparison {
  /** L'app d'où il vient. */
  from: string;
  messages: { event: string; state: 'new' | 'changed' | 'same'; changes: string[] }[];
  /** Les messages d'ici que le fichier n'a pas. */
  others: string[];
  /** L'habillage des emails est différent. */
  style: boolean;
}

/** L'habillage des emails d'une app. */
export interface Style {
  color: string;
  footer: string;
  /** Complète les liens qui commencent par /. */
  siteUrl: string | null;
  replyTo: string | null;
}

interface PreviewContent extends Content {
  link: string | null;
}

/** Ce que la personne recevra, calculé par l'API. */
export interface Preview {
  email: { title: string; html: string; text: string } | null;
  push: PreviewContent | null;
  inbox: PreviewContent | null;
}

export interface PreviewInput extends Omit<MessageInput, 'anytime' | 'group'> {
  data: Record<string, string>;
  /** Un habillage pas encore enregistré. logo absent : celui en place. */
  style?: Style & { logo?: string | null };
}

export interface Message extends MessageInput {
  event: string;
}

/** Les heures où une app envoie, chaque jour. */
export interface Hours {
  from: string;
  to: string;
}

export type Platform = 'web' | 'android' | 'ios';

/** L'app telle que l'assistant l'a enregistrée dans Firebase, par type d'appareil. */
export interface FirebaseApp {
  platform: Platform;
  /** Le package Android ou le bundle ID. */
  identifier: string;
  /** Le fichier à mettre dans l'app, ou les réglages du SDK web en JSON. */
  config: string;
}

/** Le projet Firebase d'une app. La partie secrète de sa clé ne sort jamais de l'API. */
export interface FirebaseLink {
  project: string;
  keyId: string | null;
  /** null si la clé vient d'un fichier du serveur. */
  addedBy: string | null;
  addedAt: string | null;
  apps: FirebaseApp[];
  /** Clé publique, valable pour tout le projet. */
  webPushKey: string | null;
}

/** Ce qui envoie les emails. */
export type Provider = 'sendgrid' | 'microsoft';

/** Le compte d'entreprise qui ouvre le dashboard. Son secret ne sort jamais de l'API. */
export interface SsoLink {
  issuer: string;
  clientId: string;
  name: string;
  /** AAAA-MM-JJ, ou null s'il n'expire pas. */
  expiresOn: string | null;
  /** Les mots de passe ne marchent plus. */
  required: boolean;
  testedAt: string | null;
  savedAt: string;
  savedBy: string;
}

export interface Sso {
  /** Celui qui sert à tous. */
  live: SsoLink | null;
  /** Déposé, il ne servira qu'après un essai réussi. */
  draft: SsoLink | null;
  canSave: boolean;
  /** La personne connectée : elle est déjà entrée avec ce compte, elle a un mot de passe. */
  me: { linked: boolean; password: boolean };
  /** Le nombre de personnes qui n'entrent qu'avec ce compte. */
  withoutPassword: number;
  groups: SsoGroup[];
}

/** Les membres de ce groupe reçoivent ce rôle. */
export interface SsoGroup {
  /** Tel que l'envoie le fournisseur : un identifiant, chez Microsoft. */
  group: string;
  name: string;
  /** L'identifiant du rôle. */
  role: string;
}

export type TwoFactorPolicy = 'optional' | 'admins' | 'everyone';

export interface TwoFactorSettings {
  policy: TwoFactorPolicy;
  /** Faux sans ENCRYPTION_KEY. */
  available: boolean;
  /** Les comptes locaux, et ceux qui l'ont activée. */
  accounts: number;
  enabled: number;
}

export interface SsoInput {
  issuer: string;
  clientId: string;
  secret?: string;
  name?: string;
  expiresOn?: string;
}

/** L'inscription du service dans l'annuaire Microsoft. Son secret ne sort jamais de l'API. */
export interface MicrosoftLink {
  tenant: string;
  clientId: string;
  /** Le service dans l'annuaire, pour les commandes d'Exchange. null si Microsoft ne l'a pas dit. */
  objectId: string | null;
  /** Il peut écrire depuis toutes les boîtes de l'entreprise. */
  everywhere: boolean;
  /** Le dernier essai réussi. */
  testedAt: string | null;
  /** AAAA-MM-JJ */
  expiresOn: string;
  savedAt: string;
  savedBy: string;
}

export interface Microsoft {
  link: MicrosoftLink | null;
  /** Faux si l'API n'a pas de ENCRYPTION_KEY. */
  canSave: boolean;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
  apps: {
    id: string;
    /** Les adresses depuis lesquelles elle peut écrire. */
    senders: string[];
    /** Son expéditeur habituel, s'il passe par Microsoft. */
    sender: string | null;
  }[];
}

export interface RegistrationInput {
  tenant: string;
  clientId: string;
  /** Vide pour garder celui déjà déposé. */
  secret: string;
  expiresOn: string;
}

export interface AppDetails {
  id: string;
  senderName: string;
  senderEmail: string;
  /** Ce qui envoie ses emails, sauf ceux où elle choisit une boîte Microsoft. */
  provider: Provider;
  /** Les adresses depuis lesquelles elle peut écrire par Microsoft 365. */
  senders: string[];
  /** Le service est relié à Microsoft 365. */
  microsoft: boolean;
  style: Style & { logo: boolean };
  firebase: FirebaseLink | null;
  /** Les projets Firebase déjà reliés à d'autres apps. */
  otherProjects: { project: string; apps: string[] }[];
  /** Faux si l'API n'a pas de ENCRYPTION_KEY. */
  canSaveFirebaseKey: boolean;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
  /** Faux si l'API n'a pas de PUBLIC_URL. */
  canUnsubscribe: boolean;
  devices: number;
  /** Messages acceptés et pas encore partis. */
  waiting: number;
  pausedAt: string | null;
  /** null : suspendue par sa limite. */
  pausedBy: string | null;
  /** Messages par heure. null : sans limite. */
  hourlyLimit: number | null;
  /** null : à toute heure. */
  hours: Hours | null;
  keys: ApiKey[];
  messages: Message[];
  timezone: string;
  rights: Rights;
}

export interface TestReport {
  /** Le service tourne en mode simulation : rien n'est vraiment parti. */
  dryRun: boolean;
  results: {
    channel: Channel;
    status: SendStatus;
    error: string | null;
  }[];
}

/** Du moins au plus grave. */
export type Level = 'log' | 'warn' | 'error' | 'critical';

export interface Alert {
  id: string;
  /** null : le service de notifications lui-même. */
  app: string | null;
  key: string;
  /** Signalée par l'app, et non repérée par le service. */
  reported: boolean;
  level: Level;
  title: string;
  detail: string;
  count: number;
  openedAt: string;
  lastAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  /** null : fermée toute seule. */
  resolvedBy: string | null;
  /** Fermée faute de nouvelles : rien ne dit que ce soit réglé. */
  forgotten: boolean;
  /** La personne peut la prendre en charge et la résoudre. */
  canChange: boolean;
}

export type Via = 'email' | 'push' | 'channel';

export interface AlertDelivery {
  kind: 'opened' | 'raised' | 'reminder' | 'resolved';
  level: Level;
  via: Via;
  target: string;
  createdAt: string;
  sentAt: string | null;
  error: string | null;
}

export interface AlertDetails extends Alert {
  deliveries: AlertDelivery[];
}

export interface AlertRuleInput {
  name: string;
  active: boolean;
  level: Level;
  /** Toutes les apps et le service lui-même. Sinon, ceux qui suivent. */
  everywhere: boolean;
  service: boolean;
  apps: string[];
  /** Attend ce délai, au cas où quelqu'un prenne l'alerte en charge. */
  afterMinutes: number;
  repeatMinutes: number | null;
  roles: string[];
  users: string[];
  byEmail: boolean;
  byPush: boolean;
  channels: string[];
}

export interface AlertRule extends AlertRuleInput {
  id: string;
}

export type ChannelKind = 'teams' | 'slack' | 'webhook';

export interface AlertChannel {
  id: string;
  name: string;
  kind: ChannelKind;
  /** La seule partie de l'adresse qui ressort de l'API. */
  host: string;
  lastAt: string | null;
  lastError: string | null;
}

export interface AlertSettings {
  senderName: string;
  senderEmail: string;
  dashboardUrl: string;
}

export interface Alerting {
  rules: AlertRule[];
  channels: AlertChannel[];
  settings: AlertSettings;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
}

export interface AlertDevices {
  /** null si l'API n'a pas de ENCRYPTION_KEY. */
  publicKey: string | null;
  devices: { id: string; name: string; addedAt: string }[];
}
