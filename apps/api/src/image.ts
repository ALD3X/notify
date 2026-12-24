export interface Image {
  type: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Le format et la taille d'une image. null si ce n'est ni du PNG ni du JPEG. */
export function readImage(file: Buffer): Image | null {
  try {
    const size = file.subarray(0, 8).equals(PNG)
      ? { type: 'image/png' as const, width: file.readUInt32BE(16), height: file.readUInt32BE(20) }
      : jpeg(file);
    return size?.width && size.height ? size : null;
  } catch {
    return null; // fichier coupé
  }
}

function jpeg(file: Buffer): Image | null {
  if (file.readUInt16BE(0) !== 0xffd8) return null;
  for (let at = 2; ; ) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1];
    // Les blocs C0 à CF donnent la taille, sauf ces trois-là, qui sont des tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        type: 'image/jpeg',
        height: file.readUInt16BE(at + 5),
        width: file.readUInt16BE(at + 7),
      };
    }
    at += marker === 0xff ? 1 : 2 + file.readUInt16BE(at + 2);
  }
}
