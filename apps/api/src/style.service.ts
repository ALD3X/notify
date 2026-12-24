import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from './db.js';
import type { EmailStyle } from './email.js';
import { type Image, readImage } from './image.js';
import { parseSender } from './sender.js';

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

/** Le fichier d'un logo, en base64. */
export interface LogoFile {
  type: Image['type'];
  data: string;
}

const MAX_LOGO = 100_000; // il voyage dans chaque email

/** L'habillage des emails de chaque app. */
@Injectable()
export class StyleService {
  /** Un logo sert à chaque email, et ne change presque jamais. */
  private readonly logos = new Map<string, LogoFile & { updatedAt: number }>();

  constructor(private readonly db: Pool) {}

  async get(appId: string): Promise<Style> {
    const { rows } = await this.db.query<Omit<Style, 'name'>>(
      `SELECT a.email_from AS "from", a.email_color AS color, a.email_footer AS footer,
         a.site_url AS "siteUrl", a.reply_to AS "replyTo",
         CASE WHEN l.app_id IS NOT NULL THEN json_build_object('type', l.type,
           'width', l.width, 'height', l.height, 'updatedAt', l.updated_at) END AS logo
       FROM apps a LEFT JOIN logos l ON l.app_id = a.id WHERE a.id = $1`,
      [appId],
    );
    if (!rows[0]) throw new NotFoundException(`L'app « ${appId} » n'existe pas.`);
    const { logo, ...style } = rows[0];
    const sender = parseSender(style.from);
    return {
      ...style,
      name: sender.name ?? sender.email,
      logo: logo && { ...logo, updatedAt: new Date(logo.updatedAt) },
    };
  }

  /** Le fichier du logo. null s'il vient d'être retiré. */
  async logo(appId: string, updatedAt: Date): Promise<LogoFile | null> {
    const known = this.logos.get(appId);
    if (known?.updatedAt === updatedAt.getTime()) return known;
    const { rows } = await this.db.query<{ type: Image['type']; data: Buffer; at: Date }>(
      'SELECT type, data, updated_at AS at FROM logos WHERE app_id = $1',
      [appId],
    );
    if (!rows[0]) return null;
    const { type, data, at } = rows[0];
    const file = { type, data: data.toString('base64'), updatedAt: at.getTime() };
    this.logos.set(appId, file);
    return file;
  }

  /** logo : le fichier en base64, null pour le retirer, undefined pour ne pas y toucher. */
  async save(appId: string, style: StyleInput, logo?: string | null) {
    const file = logo ? readLogo(logo) : null;
    await transaction(this.db, async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE apps SET email_color = $2, email_footer = $3, site_url = $4, reply_to = $5
         WHERE id = $1`,
        [appId, style.color, style.footer, style.siteUrl, style.replyTo],
      );
      if (!rowCount) throw new NotFoundException(`L'app « ${appId} » n'existe pas.`);
      if (logo !== undefined) await tx.query('DELETE FROM logos WHERE app_id = $1', [appId]);
      if (file) {
        await tx.query(
          'INSERT INTO logos (app_id, type, width, height, data) VALUES ($1, $2, $3, $4, $5)',
          [appId, file.type, file.width, file.height, file.data],
        );
      }
    });
  }
}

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
