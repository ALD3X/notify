import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { Format } from '../../email.js';

export const COLOR = [
  /^#[0-9a-f]{6}$/i,
  { message: "La couleur s'écrit comme #3ea2f7." },
] as const;
export const FOOTER = [
  2_000,
  { message: 'Le pied de page fait 2 000 caractères au plus.' },
] as const;

export class StyleDto {
  @Matches(...COLOR)
  color: string;

  @IsString() @MaxLength(...FOOTER)
  footer: string;

  // new URL(...).origin accepte aussi un port, utile en local.
  @IsOptional()
  @Matches(/^https?:\/\/[^\s/?#@]+\/?$/i, {
    message: "L'adresse du site s'arrête avant la première page, comme https://boutique.fr.",
  })
  siteUrl?: string | null;

  @IsOptional() @IsEmail({}, { message: "L'adresse de réponse n'est pas valide." })
  replyTo?: string | null;

  /** En base64. null pour le retirer, absent pour ne pas y toucher. */
  @IsOptional() @IsString()
  logo?: string | null;
}

/** Un message en cours d'écriture : il peut encore y manquer un titre ou un texte. */
export class DraftContentDto {
  @IsString() @MaxLength(200) title: string;
  @IsString() @MaxLength(200_000) body: string;
  @IsOptional() @IsIn(['text', 'html']) format?: Format;
  @IsOptional() @IsString() @MaxLength(60) button?: string | null;
}

export class PreviewDto {
  @IsOptional() @IsString() @MaxLength(1_000) link?: string | null;
  @IsOptional() @IsString() @MaxLength(60) label?: string | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) email?: DraftContentDto | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) push?: DraftContentDto | null;
  @IsOptional() @ValidateNested() @Type(() => DraftContentDto) inbox?: DraftContentDto | null;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  /** Un habillage pas encore enregistré. */
  @IsOptional() @ValidateNested() @Type(() => StyleDto) style?: StyleDto;
}
