import { IsIn, IsOptional, Matches, MaxLength } from 'class-validator';
import type { Format } from '../../email.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const FILLED = /\S/;
export const EVENT = [
  /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/,
  {
    message:
      "Le nom de l'événement accepte les lettres sans accent, les chiffres, les points et les tirets.",
  },
] as const;

export class EmailContentDto {
  @MaxLength(200, { message: "L'objet de l'email fait 200 caractères au plus." })
  @Matches(FILLED, { message: "L'objet de l'email est vide." })
  title: string;

  @MaxLength(200_000, { message: "Le contenu de l'email est trop long." })
  @Matches(FILLED, { message: "Le contenu de l'email est vide." })
  body: string;

  @IsOptional() @IsIn(['text', 'html'])
  format?: Format;

  @IsOptional() @MaxLength(60, { message: 'Le texte du bouton fait 60 caractères au plus.' })
  button?: string | null;
}

export class PushContentDto {
  @MaxLength(100, { message: 'Le titre du push fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Le titre du push est vide.' })
  title: string;

  // Un push entier ne peut pas dépasser 4 Ko chez Google et chez Apple.
  @MaxLength(1_000, { message: 'Le texte du push fait 1 000 caractères au plus.' })
  @Matches(FILLED, { message: 'Le texte du push est vide.' })
  body: string;
}

export class InboxContentDto {
  @MaxLength(100, { message: 'Le titre affiché dans la cloche fait 100 caractères au plus.' })
  @Matches(FILLED, { message: 'Le titre affiché dans la cloche est vide.' })
  title: string;

  @MaxLength(1_000, { message: 'Le texte affiché dans la cloche fait 1 000 caractères au plus.' })
  @Matches(FILLED, { message: 'Le texte affiché dans la cloche est vide.' })
  body: string;
}
