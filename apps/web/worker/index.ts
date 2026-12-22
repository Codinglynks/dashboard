import { APP_BUILD_HEADER, APP_NEED_REFRESH_HEADER } from '@panel/shared';

/**
 * Worker « web » : sert les assets statiques (via la plateforme d'assets) et relaie
 * toutes les requêtes /api/* vers le Worker `api` par Service Binding.
 *
 * La requête est transmise telle quelle : l'URL publique, les cookies et l'en-tête
 * Origin sont conservés, le frontend et l'API partagent la même origine.
 */
export interface Env {
  API: Fetcher;
  ASSETS: Fetcher;
}

export function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

// Build déployé avec ce Worker (/version.json, écrit par vite.config.ts), lu une fois par isolat.
let deployedBuild: Promise<string | null> | null = null;

function readDeployedBuild(env: Env, url: URL): Promise<string | null> {
  deployedBuild ??= env.ASSETS.fetch(new Request(new URL('/version.json', url)))
    .then(async (res) => (res.ok ? ((await res.json()) as { build?: string }).build : null) ?? null)
    .catch(() => null);
  return deployedBuild;
}

/** Une page construite avant le dernier déploiement doit se recharger : on le lui dit dans la réponse. */
async function markOutdated(request: Request, res: Response, env: Env, url: URL) {
  const build = request.headers.get(APP_BUILD_HEADER);
  if (!build) return res;
  const deployed = await readDeployedBuild(env, url);
  if (!deployed || deployed === build) return res;
  const marked = new Response(res.body, res);
  marked.headers.set(APP_NEED_REFRESH_HEADER, '1');
  return marked;
}

/**
 * Fichier du build absent (déploiement en cours de propagation, ancien build) : la plateforme d'assets renvoie
 * index.html avec le cache d'un an de /assets/*, et l'application reste blanche. Vrai 404, jamais enregistré.
 */
function missingAsset(pathname: string, res: Response): boolean {
  const type = res.headers.get('Content-Type') ?? '';
  return pathname.startsWith('/assets/') && type.startsWith('text/html');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (isApiPath(url.pathname)) {
      return markOutdated(request, await env.API.fetch(request), env, url);
    }
    const res = await env.ASSETS.fetch(request);
    if (missingAsset(url.pathname, res)) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return res;
  },
} satisfies ExportedHandler<Env>;

/** Réservé aux tests. */
export function resetDeployedBuild(): void {
  deployedBuild = null;
}
