/**
 * Fichiers proposés par la page (`<a download href="blob:…">`) : la WebView les ignore. Ils sont transmis par
 * morceaux à l'application, qui les enregistre dans Téléchargements.
 */
import type { PanelAppPlugin } from './plugins';

/** Multiple de 3 : chaque morceau donne un base64 complet, sans remplissage au milieu du fichier. */
export const CHUNK_BYTES = 3 * 128 * 1024;

export type FileBridge = Pick<PanelAppPlugin, 'beginFile' | 'appendFile' | 'finishFile'>;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Renvoie l'identifiant du fichier enregistré, ou null si l'utilisateur a renoncé. */
export async function saveBlob(
  bridge: FileBridge,
  blob: Blob,
  name: string,
): Promise<string | null> {
  const { id } = await bridge.beginFile({ name, type: blob.type });
  for (let start = 0; start < blob.size; start += CHUNK_BYTES) {
    const chunk = await blob.slice(start, start + CHUNK_BYTES).arrayBuffer();
    await bridge.appendFile({ id, data: toBase64(new Uint8Array(chunk)) });
  }
  const { saved } = await bridge.finishFile({ id });
  return saved ? id : null;
}

/**
 * Intercepte les liens `blob:` à télécharger. Le contenu est retenu dès `createObjectURL` : EDP libère l'adresse
 * juste après le clic, et la CSP interdit de relire une adresse `blob:`.
 */
export function interceptBlobLinks(save: (blob: Blob, name: string) => void): () => void {
  const { createObjectURL, revokeObjectURL } = URL;
  const blobs = new Map<string, Blob>();
  URL.createObjectURL = (object) => {
    const url = createObjectURL.call(URL, object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    blobs.delete(url);
    revokeObjectURL.call(URL, url);
  };
  const onClick = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[download]');
    const blob = link && blobs.get(link.href);
    if (!blob) return;
    event.preventDefault();
    save(blob, link.download);
  };
  document.addEventListener('click', onClick, true);
  return () => {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    document.removeEventListener('click', onClick, true);
  };
}
