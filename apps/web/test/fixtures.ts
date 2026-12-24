import type { AppDetails, Message, Send } from '@/lib/types';

/** Un email parti. */
export const send: Send = {
  id: 'n1',
  app: 'boutique',
  event: 'order.paid',
  channel: 'email',
  userId: 'u1',
  recipient: 'lea@exemple.fr',
  status: 'sent',
  error: null,
  attempts: 1,
  createdAt: '2026-12-23T10:00:00.000Z',
  queuedAt: null,
  sendAt: null,
  dueAt: null,
  planned: false,
  sentAt: '2026-12-23T10:00:02.000Z',
  deliveredAt: null,
  openedAt: null,
  clickedAt: null,
  complainedAt: null,
  rejectedAt: null,
  rejectReason: null,
  resendable: false,
};

export const message: Message = {
  event: 'order.shipped',
  anytime: false,
  link: '/commandes/{{numero}}',
  label: null,
  email: { title: 'Colis {{numero}}', body: '<p>En route</p>', format: 'html', button: null },
  push: { title: 'Colis expédié', body: 'En route' },
};

export const app: AppDetails = {
  id: 'boutique',
  senderName: 'Boutique',
  senderEmail: 'no-reply@exemple.fr',
  style: { color: '#17223e', footer: '', siteUrl: null, replyTo: null, logo: false },
  firebase: null,
  otherProjects: [],
  canSaveFirebaseKey: true,
  dryRun: false,
  canUnsubscribe: true,
  devices: 0,
  waiting: 0,
  pausedAt: null,
  pausedBy: null,
  hourlyLimit: null,
  hours: { from: '08:00', to: '18:00' },
  keys: [],
  messages: [],
  timezone: 'Europe/Paris',
  rights: { write: true, delete: true },
};
