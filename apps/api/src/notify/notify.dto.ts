import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { type AttachmentInput, MAX_FILES } from '../files.js';

export class AttachmentDto implements AttachmentInput {
  @MaxLength(150, { message: "Le nom d'une pièce jointe fait 150 caractères au plus" })
  @Matches(/^[^\p{Cc}\\/:*?"<>|]*[^\p{Cc}\\/:*?"<>|.\s]$/u, {
    message: "Le nom d'une pièce jointe ne contient ni / ni caractère spécial, comme devis-12.pdf",
  })
  filename: string;

  @IsString() content: string;

  @IsOptional()
  @Matches(/^[\w.+-]{1,60}\/[\w.+-]{1,100}$/, {
    message: 'contentType est un type de fichier, comme application/pdf',
  })
  contentType?: string;
}

/** Ce qui vaut pour toutes les personnes d'un envoi. */
class CommonDto {
  @IsString() @IsNotEmpty() event: string;
  /** Unique par événement métier, ex. "order42:shipped" */
  @IsString() @IsNotEmpty() idempotencyKey: string;
  /**
   * La boîte Microsoft 365 qui écrit : celle de la personne connectée, ou une adresse partagée.
   * Sans elle, l'expéditeur de l'app.
   */
  @IsOptional() @IsEmail() from?: string;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  /** Durée d'intérêt du message, en secondes. Au plus 28 jours, la limite de Firebase. */
  @IsOptional() @IsInt() @Min(1) @Max(28 * 24 * 3600) ttl?: number;
  /** Date d'envoi souhaitée. Sans elle, dès que possible. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/, {
    message: 'sendAt doit être une date avec son fuseau, comme 2027-01-04T09:00:00+01:00',
  })
  sendAt?: string;
  /** Jointes à l'email. Les autres canaux ne les montrent pas. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => AttachmentDto)
  @ArrayMaxSize(MAX_FILES, { message: `Un email a ${MAX_FILES} pièces jointes au plus` })
  attachments?: AttachmentDto[];
}

export class NotifyDto extends CommonDto {
  @IsString() @IsNotEmpty() userId: string;
  @IsOptional() @IsEmail() email?: string;
}

export class RecipientDto {
  @IsString() @IsNotEmpty() userId: string;
  @IsOptional() @IsEmail({}, { message: "Une adresse de recipients n'est pas valable" })
  email?: string;
  /** Complète data, pour cette personne. */
  @IsOptional() @IsObject() data?: Record<string, unknown>;
}

export class NotifyManyDto extends CommonDto {
  @IsArray() @ArrayNotEmpty() @ValidateNested({ each: true }) @Type(() => RecipientDto)
  @ArrayMaxSize(1_000, { message: 'recipients contient 1 000 personnes au plus' })
  recipients: RecipientDto[];
}

export class CancelDto {
  @IsString() @IsNotEmpty() idempotencyKey: string;
}
