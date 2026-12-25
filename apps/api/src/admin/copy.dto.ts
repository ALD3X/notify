import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsNotEmptyObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { FILE_TYPE } from './copy.service.js';
import { EVENT } from './messages/content.dto.js';
import { MessageDto } from './messages/message.dto.js';
import { COLOR, FOOTER } from './messages/style.dto.js';

export class FileMessageDto extends MessageDto {
  @Matches(...EVENT)
  event: string;
}

export class FileStyleDto {
  @Matches(...COLOR)
  color: string;

  @IsString() @MaxLength(...FOOTER)
  footer: string;

  @IsOptional() @IsString()
  logo?: string | null;
}

export class FileDto {
  @Equals(FILE_TYPE, { message: "Ce fichier ne vient pas de l'export des messages." })
  type: typeof FILE_TYPE;

  @IsString()
  app: string;

  @IsArray() @ArrayMaxSize(1_000) @ValidateNested({ each: true }) @Type(() => FileMessageDto)
  messages: FileMessageDto[];

  @IsNotEmptyObject() @ValidateNested() @Type(() => FileStyleDto)
  style: FileStyleDto;
}

export class CompareDto {
  @IsNotEmptyObject() @ValidateNested() @Type(() => FileDto)
  file: FileDto;
}

export class ImportDto extends CompareDto {
  /** Les messages à remplacer ou à ajouter. */
  @IsArray() @IsString({ each: true })
  events: string[];

  /** Remplacer aussi l'habillage des emails. */
  @IsBoolean()
  style: boolean;
}
