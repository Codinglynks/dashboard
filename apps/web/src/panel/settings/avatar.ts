/**
 * Photo de profil : recadrage carré et réduction dans le navigateur (256 px, JPEG), pour rester loin de la
 * limite de l'API. L'image est lue localement : rien n'est envoyé avant que l'utilisateur ait choisi le fichier.
 */
import { AVATAR_MIMES } from '@panel/shared';
import { ApiError } from '../../api';

export const AVATAR_SIDE = 256;
/** Attribut `accept` du champ de fichier. */
export const AVATAR_ACCEPT = AVATAR_MIMES.join(',');
/** Taille maximale du fichier choisi, avant réduction. */
const INPUT_MAX_BYTES = 10 * 1024 * 1024;

/** URL de la photo du compte connecté ; la version change à chaque dépôt (invalidation du cache). */
export function avatarUrl(version: string): string {
  return `/api/account/avatar?v=${encodeURIComponent(version)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ApiError(0, 'avatar_read', 'Impossible de lire cette image.'));
    img.src = src;
  });
}

/** Recadre l'image au centre en carré, la réduit à 256 px et la renvoie en data URL JPEG. */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!(AVATAR_MIMES as readonly string[]).includes(file.type)) {
    throw new ApiError(0, 'avatar_type', 'Choisissez une image JPEG, PNG ou WebP.');
  }
  if (file.size > INPUT_MAX_BYTES) {
    throw new ApiError(0, 'avatar_size', 'Image trop lourde (10 Mo au plus).');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIDE;
    canvas.height = AVATAR_SIDE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ApiError(0, 'avatar_canvas', 'Impossible de préparer la photo.');
    // Fond blanc : un PNG transparent devient un JPEG lisible.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
