import { BadRequestException } from '@nestjs/common';
import type { EmailStyle } from './email-page.js';
import { type Image, readImage } from './image.js';

/** Ce qui se règle dans le dashboard, sans le logo. */
export interface StyleInput {
  color: string;
  footer: string;
  siteUrl: string | null;
  replyTo: string | null;
}

export interface Style extends StyleInput, EmailStyle {
  /** L'expéditeur : « Ma Boutique <no-reply@boutique.fr> ». */
  from: string;
  logo: (Image & { updatedAt: Date }) | null;
}

export interface Look {
  color: string;
  footer: string;
  /** Le fichier en base64, null pour le retirer, absent pour ne pas y toucher. */
  logo?: string | null;
}

/** Le fichier d'un logo, en base64. */
export interface LogoFile {
  type: Image['type'];
  data: string;
}

const MAX_LOGO = 100_000; // il voyage dans chaque email

/** Vérifie un logo déposé dans le dashboard. */
export function readLogo(base64: string): Image & { data: Buffer } {
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_LOGO) {
    throw new BadRequestException('Le logo pèse 100 Ko au plus : il part avec chaque email.');
  }
  const image = readImage(data);
  if (!image) {
    throw new BadRequestException(
      'Le logo est une image PNG ou JPEG. Les messageries n’affichent pas les autres formats.',
    );
  }
  return { ...image, data };
}
