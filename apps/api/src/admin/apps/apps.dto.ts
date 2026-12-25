import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  Matches,
  MaxLength,
} from 'class-validator';
import { type Provider, PROVIDERS } from '../../notify/notification.js';

// Ces messages d'erreur s'affichent tels quels dans le dashboard.
const FILLED = /\S/;

export class SenderDto {
  @MaxLength(80, { message: "Le nom de l'expéditeur fait 80 caractères au plus." })
  senderName: string;

  @IsEmail({}, { message: "L'adresse de l'expéditeur n'est pas valide." })
  senderEmail: string;
}

export class UpdateSenderDto extends SenderDto {
  @IsOptional() @IsIn(PROVIDERS)
  provider?: Provider;
}

export class SendersDto {
  @IsArray()
  @ArrayMaxSize(100, { message: 'La liste accepte 100 adresses au plus.' })
  @Matches(/^[^\s@,;<>"]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i, {
    each: true,
    message:
      'Écrivez une adresse par ligne, comme support@entreprise.fr, ou @entreprise.fr pour tout le domaine.',
  })
  senders: string[];
}

export class CreateAppDto extends SenderDto {
  @Matches(/^[a-z0-9][a-z0-9_-]{0,39}$/, {
    message:
      "L'identifiant accepte les minuscules, les chiffres et les tirets, sur 40 caractères au plus.",
  })
  id: string;
}

export class CreateKeyDto {
  @MaxLength(60, { message: 'Le nom de la clé fait 60 caractères au plus.' })
  @Matches(FILLED, { message: 'Donnez un nom à la clé.' })
  name: string;
}
