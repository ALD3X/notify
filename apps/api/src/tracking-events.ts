import { createPublicKey, type KeyObject } from 'node:crypto';

/** Un événement du webhook SendGrid. Seuls les champs utiles sont décrits. */
export interface SendGridEvent {
  event: string;
  timestamp: number; // en secondes
  /** Ajouté par EmailProcessor à chaque email. */
  notification_id?: string;
  sg_machine_open?: boolean;
  bounce_classification?: string;
  reason?: string;
}

type Kind = 'delivered' | 'opened' | 'clicked' | 'complained' | 'rejected';

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Ce qu'un événement nous apprend, ou null s'il ne sert pas. */
export function interpret(e: SendGridEvent): { kind: Kind; reason?: string } | null {
  switch (e.event) {
    case 'delivered':
      return { kind: 'delivered' };
    case 'open':
      // Apple Mail charge les images sans que la personne ait ouvert l'email.
      return { kind: e.sg_machine_open ? 'delivered' : 'opened' };
    case 'click':
      return { kind: 'clicked' };
    case 'spamreport':
      return { kind: 'complained' };
    case 'bounce':
      return { kind: 'rejected', reason: e.bounce_classification ?? 'Unclassified' };
    case 'dropped': // l'adresse est dans une liste de suppression de SendGrid
      return { kind: 'rejected', reason: e.reason ?? 'Unclassified' };
    default:
      return null;
  }
}

export function readKey(): KeyObject | null {
  const key = process.env.SENDGRID_WEBHOOK_KEY;
  if (!key) return null;
  try {
    return createPublicKey({
      key: Buffer.from(key, 'base64'),
      format: 'der',
      type: 'spki',
    });
  } catch {
    throw new Error("SENDGRID_WEBHOOK_KEY n'est pas une clé publique SendGrid");
  }
}
