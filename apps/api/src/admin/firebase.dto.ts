import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class FirebaseKeyDto {
  /** Le contenu du fichier .json, tel quel. */
  @ValidateIf((dto: FirebaseKeyDto) => !dto.from)
  @IsString()
  @MaxLength(20_000, { message: 'Ce fichier est trop gros pour être une clé Firebase.' })
  json: string;

  /** Ou l'app dont il faut reprendre la clé, pour partager son projet Firebase. */
  @IsOptional() @IsString()
  from?: string;

  /** La personne a confirmé le changement de projet Firebase. */
  @IsOptional() @IsBoolean()
  replaceProject?: boolean;
}

/** Les types d'appareils visés. Android et l'iPhone se désignent par leur identifiant. */
export class FirebaseAppsDto {
  @IsBoolean()
  web: boolean;

  @IsOptional()
  @Matches(/^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/, {
    message: 'Le nom du package Android ressemble à fr.entreprise.app.',
  })
  android?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/, {
    message: "Le bundle ID de l'iPhone ressemble à fr.entreprise.app.",
  })
  ios?: string;
}

export class WebPushKeyDto {
  @IsString() @MaxLength(200)
  key: string;
}

export class TestPushDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  fid: string;
}
