/**
 * Contenu HTML des mails. Le navigateur ne charge jamais une image sur un autre domaine : chaque image distante
 * est remplacée par un lien vers notre relais (`/api/gmail/image`), qui la lit à sa place (l'expéditeur ne voit
 * pas l'adresse IP du lecteur). Le HTML est ensuite assaini par DOMPurify dans le navigateur.
 */
import type { Bindings } from '../env';
import type { MailFull } from '../integrations/google/gmail';
import { decryptJson, encryptJson } from '../lib/crypto';
import { badRequest, HttpError } from '../lib/http';

const MAX_HTML = 1_000_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

/** Images matricielles : un SVG peut contenir du script. */
export const RASTER_IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/;

interface ImageToken {
  kind: 'gmail-image';
  userId: string;
  url: string;
}

export const imageContext = (userId: string) => `gmail-image:${userId}`;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** HTMLRewriter renvoie les attributs tels quels, entités comprises. */
const decodeAttribute = (s: string) =>
  s
    .replace(/&#0*38;|&#x0*26;|&amp;|&quot;/gi, (entity) => (/^&quot;$/i.test(entity) ? '"' : '&'))
    .trim();

/** Pixel de suivi déclaré : image d'un pixel (ou moins) de large ou de haut. */
const isPixel = (size: string | null) => size !== null && /^\s*[01](px)?\s*$/i.test(size);

export async function renderMailHtml(env: Bindings, userId: string, m: MailFull): Promise<string> {
  if (m.html === null) {
    return `<div style="white-space: pre-wrap">${escapeHtml((m.text ?? '').slice(0, MAX_HTML))}</div>`;
  }
  const inline = new Map(m.inlineImages.map((i) => [i.contentId, i.partId]));
  return new HTMLRewriter()
    .on('img', {
      async element(img) {
        const src = decodeAttribute(img.getAttribute('src') ?? '');
        img.removeAttribute('srcset');
        if (/^data:image\//i.test(src)) return;
        if (isPixel(img.getAttribute('width')) || isPixel(img.getAttribute('height'))) {
          img.remove();
          return;
        }
        if (/^cid:/i.test(src)) {
          const partId = inline.get(src.slice(4));
          if (partId) {
            img.setAttribute(
              'src',
              `/api/gmail/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(partId)}?inline=1`,
            );
            return;
          }
        } else if (/^(https?:)?\/\//i.test(src)) {
          const url = src.startsWith('//') ? `https:${src}` : src;
          const token: ImageToken = { kind: 'gmail-image', userId, url };
          img.setAttribute(
            'src',
            `/api/gmail/image?t=${encodeURIComponent(await encryptJson(env, imageContext(userId), token))}`,
          );
          return;
        }
        img.removeAttribute('src');
      },
    })
    .transform(
      new Response(m.html.slice(0, MAX_HTML), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    )
    .text();
}

/** URL publique acceptable : nom de domaine, port par défaut, jamais notre propre site ni un réseau interne. */
export function isAllowedImageUrl(raw: string, ownOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return (
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    host.includes('.') &&
    !host.includes(':') &&
    !/^[\d.]+$/.test(host) && // adresse IPv4 (l'analyseur d'URL normalise les autres écritures)
    !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host) &&
    host !== new URL(ownOrigin).hostname
  );
}

const unavailable = () => new HttpError(502, 'image_unavailable', 'Image indisponible');

/** Interrompt la lecture au-delà de la taille maximale. */
function limitSize(body: ReadableStream<Uint8Array>, max: number): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > max) controller.error(new Error('Image trop volumineuse'));
        else controller.enqueue(chunk);
      },
    }),
  );
}

/** Lit l'image désignée par un jeton émis pour cet utilisateur (pas de proxy ouvert). */
export async function fetchMailImage(
  env: Bindings,
  userId: string,
  rawToken: string,
  ownOrigin: string,
): Promise<{ type: string; body: ReadableStream<Uint8Array> }> {
  let token: ImageToken;
  try {
    token = await decryptJson<ImageToken>(env, imageContext(userId), rawToken);
  } catch {
    throw badRequest('Image invalide', 'invalid_image');
  }
  if (token.kind !== 'gmail-image' || token.userId !== userId) {
    throw badRequest('Image invalide', 'invalid_image');
  }
  let url = token.url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedImageUrl(url, ownOrigin)) throw badRequest('Image refusée', 'invalid_image');
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        headers: { Accept: 'image/*', 'User-Agent': 'Mozilla/5.0 (compatible; image-proxy)' },
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      });
    } catch {
      throw unavailable();
    }
    const location = res.headers.get('Location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      try {
        url = new URL(location, url).href;
      } catch {
        throw unavailable();
      }
      continue;
    }
    const type = (res.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
    const length = Number(res.headers.get('Content-Length') ?? 0);
    if (!res.ok || !res.body || !RASTER_IMAGE.test(type) || length > MAX_IMAGE_BYTES) {
      await res.body?.cancel();
      throw unavailable();
    }
    return { type, body: limitSize(res.body, MAX_IMAGE_BYTES) };
  }
  throw unavailable();
}
