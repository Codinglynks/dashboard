/**
 * Impression : dans une WebView, `window.print()` ne fait rien et `window.open('')` n'ouvre pas de fenêtre. Les deux
 * passent par le service d'impression d'Android, sans modifier les écrans d'EDP qui les appellent.
 */
import type { PanelAppPlugin } from './plugins';

export type PrintBridge = Pick<PanelAppPlugin, 'printPage' | 'printHtml'>;

/** Fenêtre factice : reçoit le contenu à imprimer comme une vraie (`document.write`, `body.innerHTML`, `print`). */
export function createPrintWindow(printHtml: (title: string, html: string) => void): Window {
  // Document inerte : ni script ni image n'y sont chargés.
  const doc = document.implementation.createHTMLDocument('');
  let written = '';
  const fakeDocument = {
    get title() {
      return doc.title;
    },
    set title(title: string) {
      doc.title = title;
    },
    body: doc.body,
    write(...parts: string[]) {
      written += parts.join('');
    },
    close() {
      /* le contenu est lu à l'impression */
    },
  };
  return {
    document: fakeDocument,
    focus() {},
    close() {},
    print() {
      const html = written || doc.documentElement.outerHTML;
      const title = new DOMParser().parseFromString(html, 'text/html').title;
      printHtml(title, html);
    },
  } as unknown as Window;
}

export function interceptPrinting(bridge: PrintBridge, onError: () => void): () => void {
  const { open, print } = window;
  window.open = (url, target, features) =>
    url
      ? open.call(window, url, target, features)
      : createPrintWindow((title, html) => void bridge.printHtml({ title, html }).catch(onError));
  // L'emploi du temps d'EDP retire sa mise en page d'impression à l'évènement `afterprint`.
  window.print = () =>
    void bridge
      .printPage({ title: document.title })
      .catch(onError)
      .finally(() => window.dispatchEvent(new Event('afterprint')));
  return () => {
    window.open = open;
    window.print = print;
  };
}
