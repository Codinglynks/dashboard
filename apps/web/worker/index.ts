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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (isApiPath(url.pathname)) {
      return env.API.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
