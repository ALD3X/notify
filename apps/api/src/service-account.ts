import { createPrivateKey } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

/** Ce qu'il faut garder du fichier .json de Firebase. */
export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  keyId: string | null;
}

const HOW_TO =
  'Dans la console Firebase, ouvrez Paramètres, onglet Comptes de service, puis « Générer une clé privée ».';

/** Lit le fichier. Les erreurs s'affichent telles quelles dans le dashboard. */
export function parseServiceAccount(text: string): ServiceAccount {
  if (text.trimStart().startsWith('-----BEGIN')) {
    throw new BadRequestException(
      "C'est une clé Apple (.p8). Elle se dépose dans la console Firebase, onglet Cloud Messaging, pas ici.",
    );
  }

  let file: Record<string, unknown> | null;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BadRequestException("Ce fichier n'est pas un fichier .json valide.");
  }
  if (file?.project_info) {
    throw new BadRequestException(
      `C'est le google-services.json de l'app Android, pas la clé du serveur. ${HOW_TO}`,
    );
  }
  const { type, project_id, client_email, private_key, private_key_id } = file ?? {};
  if (
    type !== 'service_account' ||
    typeof project_id !== 'string' ||
    typeof client_email !== 'string' ||
    typeof private_key !== 'string'
  ) {
    throw new BadRequestException(`Ce n'est pas une clé de compte de service. ${HOW_TO}`);
  }
  try {
    createPrivateKey(private_key);
  } catch {
    throw new BadRequestException(
      'La clé privée de ce fichier est abîmée. Générez-en une nouvelle dans la console Firebase.',
    );
  }
  return {
    projectId: project_id,
    clientEmail: client_email,
    privateKey: private_key,
    keyId: typeof private_key_id === 'string' ? private_key_id : null,
  };
}
