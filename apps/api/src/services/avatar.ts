/**
 * Photo de profil du panel : décodage et vérification de l'image envoyée en data URL base64. L'API ne fait
 * confiance ni au type déclaré ni à la taille du texte : la signature du fichier doit correspondre au type.
 */
import { AVATAR_MAX_BYTES, type AvatarMime } from '@panel/shared';
import { badRequest } from '../lib/http';

export interface DecodedAvatar {
  mime: AvatarMime;
  /** Octets exacts de l'image (ArrayBuffer : binding D1 en BLOB). */
  data: ArrayBuffer;
}

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function hasSignature(mime: AvatarMime, b: Uint8Array): boolean {
  switch (mime) {
    case 'image/jpeg':
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case 'image/png':
      return b[0] === 0x89 && asciiAt(b, 1, 4) === 'PNG';
    case 'image/webp':
      return asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 12) === 'WEBP';
  }
}

export function decodeAvatar(dataUrl: string): DecodedAvatar {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw badRequest('Image attendue (JPEG, PNG ou WebP)', 'invalid_avatar');
  const mime = match[1] as AvatarMime;

  let binary: string;
  try {
    binary = atob(match[2] ?? '');
  } catch {
    throw badRequest('Image illisible', 'invalid_avatar');
  }
  if (binary.length === 0 || binary.length > AVATAR_MAX_BYTES) {
    throw badRequest('Image trop lourde (256 Ko au plus)', 'avatar_too_large');
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (!hasSignature(mime, bytes)) throw badRequest('Image illisible', 'invalid_avatar');
  return { mime, data: bytes.buffer };
}
