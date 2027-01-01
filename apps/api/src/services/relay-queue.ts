import { DurableObject } from 'cloudflare:workers';
import type { Bindings } from '../env';

/** Au-delà, l'appel est abandonné : le client n'attend plus. */
const MAX_WAIT_MS = 25_000;
/** Plus long que le délai du relais (9 s) : il a toujours fini quand l'appel suivant part. */
const TIMEOUT_MS = 15_000;

/**
 * File d'attente du relais École Directe quand il passe par WireGuard. Un `.conf` n'a qu'une session à la fois côté
 * serveur : deux tunnels simultanés se couperaient l'un l'autre. Instance unique, une requête à la fois.
 */
export class RelayQueue extends DurableObject<Bindings> {
  private last: Promise<unknown> = Promise.resolve();

  override async fetch(request: Request): Promise<Response> {
    const arrivedAt = Date.now();
    const body = await request.arrayBuffer();
    const run = this.last.then(async () => {
      if (Date.now() - arrivedAt > MAX_WAIT_MS) return new Response(null, { status: 504 });
      try {
        return await fetch(request.url, {
          method: request.method,
          headers: request.headers,
          body: body.byteLength > 0 ? body : undefined,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return new Response(null, { status: 504 });
      }
    });
    this.last = run;
    return run;
  }
}
