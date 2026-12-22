/** Nom de fichier sûr pour Content-Disposition (ASCII + forme encodée RFC 5987). */
export function contentDisposition(name: string | undefined): string {
  const clean = (name ?? 'fichier').replace(/[\r\n"\\/]/g, '').slice(0, 150) || 'fichier';
  const ascii = clean.normalize('NFD').replace(/[^\x20-\x7e]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
