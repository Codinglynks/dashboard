/** Fourni par l'indicateur `nodejs_als` (wrangler.toml) ; évite d'ajouter tous les types de Node au Worker. */
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
