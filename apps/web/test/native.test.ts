// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTopLayer, handleBack, historyIndex } from '../src/panel/native/back';
import { CHUNK_BYTES, interceptBlobLinks, saveBlob } from '../src/panel/native/files';
import { createPrintWindow, interceptPrinting } from '../src/panel/native/print';
import {
  candidateToPrompt,
  failureText,
  includesRelease,
  lastCheckText,
  progressText,
  rememberPrompt,
  sizeText,
} from '../src/panel/native/update';
import type { UpdateState } from '../src/panel/native/update';
import { isAppPage } from '../src/panel/native/useNativeShell';
import { visibleSections } from '../src/panel/settings/sections';

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('alerte touchée', () => {
  it('n’ouvre qu’une page de Panel', () => {
    expect(isAppPage('/app/-/grades')).toBe(true);
    for (const url of [
      '//evil.test/app/',
      'https://evil.test',
      '/api/auth/logout',
      '',
      undefined,
    ]) {
      expect(isAppPage(url)).toBe(false);
    }
  });
});

describe('retour d’Android', () => {
  const context = () => ({ goBack: vi.fn(), exit: vi.fn() });

  it('ferme d’abord la fenêtre du dessus, par sa croix', () => {
    document.body.innerHTML = `
      <div id="pop-up"><button class="default-closing-cross" id="first"></button></div>
      <div id="pop-up"><button class="default-closing-cross" id="second"></button></div>`;
    const first = vi.fn();
    const second = vi.fn();
    document.getElementById('first')!.addEventListener('click', first);
    document.getElementById('second')!.addEventListener('click', second);
    expect(closeTopLayer()).toBe(true);
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });

  it('utilise Échap sans croix, et le bouton d’une bottom sheet', () => {
    document.body.innerHTML = '<div id="pop-up"></div>';
    const keys: string[] = [];
    const listen = (event: KeyboardEvent) => keys.push(event.key);
    document.addEventListener('keydown', listen);
    expect(closeTopLayer()).toBe(true);
    document.removeEventListener('keydown', listen);
    expect(keys).toEqual(['Escape']);

    document.body.innerHTML = '<div id="bottom-sheet"><button id="close-button"></button></div>';
    const close = vi.fn();
    document.getElementById('close-button')!.addEventListener('click', close);
    expect(closeTopLayer()).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it('ferme un menu ouvert avant la fenêtre qui le contient', () => {
    document.body.innerHTML = `
      <div id="pop-up"><button class="default-closing-cross"></button>
        <div class="drop-down-menu focus"><button class="selected"></button></div></div>`;
    const menu = vi.fn();
    const cross = vi.fn();
    document.querySelector('.selected')!.addEventListener('click', menu);
    document.querySelector('.default-closing-cross')!.addEventListener('click', cross);
    closeTopLayer();
    expect(menu).toHaveBeenCalledOnce();
    expect(cross).not.toHaveBeenCalled();
  });

  it('attend la fin d’une fermeture en cours', () => {
    document.body.innerHTML = '<div id="pop-up" class="closing"></div>';
    expect(closeTopLayer()).toBe(true);
    document.body.innerHTML = '';
    expect(closeTopLayer()).toBe(false);
  });

  it('revient en arrière, puis quitte sur la première page', () => {
    const inside = context();
    handleBack({ closeLayer: () => false, canGoBack: true, index: 2, ...inside });
    expect(inside.goBack).toHaveBeenCalledOnce();
    expect(inside.exit).not.toHaveBeenCalled();

    const first = context();
    handleBack({ closeLayer: () => false, canGoBack: true, index: 0, ...first });
    expect(first.exit).toHaveBeenCalledOnce();

    const layer = context();
    handleBack({ closeLayer: () => true, canGoBack: true, index: 2, ...layer });
    expect(layer.goBack).not.toHaveBeenCalled();
    expect(layer.exit).not.toHaveBeenCalled();
  });

  it('lit la position de react-router', () => {
    expect(historyIndex({ idx: 3 })).toBe(3);
    expect(historyIndex(null)).toBe(0);
  });
});

describe('fichiers', () => {
  it('transmet le fichier entier par morceaux', async () => {
    const bytes = new Uint8Array(CHUNK_BYTES + 10).map((_, i) => i % 251);
    const received: string[] = [];
    const bridge = {
      beginFile: vi.fn().mockResolvedValue({ id: 'f1' }),
      appendFile: vi.fn(async ({ data }: { data: string }) => void received.push(data)),
      finishFile: vi.fn().mockResolvedValue({ saved: true }),
    };
    const blob = { size: bytes.length, type: 'application/pdf' } as Blob;
    blob.slice = (start = 0, end = bytes.length) =>
      ({ arrayBuffer: async () => bytes.slice(start, end).buffer }) as Blob;
    await expect(saveBlob(bridge, blob, 'cours.pdf')).resolves.toBe('f1');
    expect(bridge.beginFile).toHaveBeenCalledWith({ name: 'cours.pdf', type: 'application/pdf' });
    expect(received).toHaveLength(2);
    expect(Buffer.concat(received.map((part) => Buffer.from(part, 'base64')))).toEqual(
      Buffer.from(bytes),
    );
  });

  it('renvoie null si l’utilisateur renonce', async () => {
    const bridge = {
      beginFile: vi.fn().mockResolvedValue({ id: 'f1' }),
      appendFile: vi.fn(),
      finishFile: vi.fn().mockResolvedValue({ saved: false }),
    };
    await expect(saveBlob(bridge, new Blob([]), 'vide.txt')).resolves.toBeNull();
  });

  describe('liens blob:', () => {
    const { createObjectURL, revokeObjectURL } = URL;
    beforeEach(() => {
      let n = 0;
      URL.createObjectURL = () => `blob:http://localhost/${++n}`;
      URL.revokeObjectURL = () => undefined;
    });
    afterEach(() => {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
    });

    it('enregistre le contenu même si l’adresse est libérée aussitôt', () => {
      const save = vi.fn();
      const stop = interceptBlobLinks(save);
      const blob = new Blob(['x']);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'devoir.pdf';
      document.body.appendChild(link);
      link.click();
      URL.revokeObjectURL(link.href);
      stop();
      expect(save).toHaveBeenCalledExactlyOnceWith(blob, 'devoir.pdf');
    });

    it('laisse passer les autres liens', () => {
      const save = vi.fn();
      const stop = interceptBlobLinks(save);
      document.body.innerHTML = '<a href="#ici">Lien</a>';
      document.querySelector('a')!.click();
      stop();
      expect(save).not.toHaveBeenCalled();
    });
  });
});

describe('impression', () => {
  it('imprime ce que la page écrit dans la fenêtre, titre compris', () => {
    const printHtml = vi.fn();
    const written = createPrintWindow(printHtml);
    written.document.write('<html><head><title>Message</title></head><body>Bonjour</body></html>');
    written.document.close();
    written.print();
    expect(printHtml).toHaveBeenLastCalledWith('Message', expect.stringContaining('Bonjour'));

    const filled = createPrintWindow(printHtml);
    filled.document.title = 'Impression';
    filled.document.body.innerHTML = '<p>Salut</p>';
    filled.print();
    expect(printHtml).toHaveBeenLastCalledWith('Impression', expect.stringContaining('Salut'));
  });

  it('signale la fin de l’impression de la page, même en échec', async () => {
    const onError = vi.fn();
    const bridge = { printPage: vi.fn().mockRejectedValue(new Error()), printHtml: vi.fn() };
    const stop = interceptPrinting(bridge, onError);
    const after = new Promise((resolve) =>
      window.addEventListener('afterprint', resolve, { once: true }),
    );
    window.print();
    await after;
    stop();
    expect(onError).toHaveBeenCalledOnce();
  });
});

describe('écran de mise à jour', () => {
  it('n’existe que dans l’application', () => {
    const ids = (native: boolean) => visibleSections(native).map((section) => section.id);
    expect(ids(false)).not.toContain('mise-a-jour');
    expect(ids(true)).toContain('mise-a-jour');
  });

  it('écrit les tailles, la progression et la date', () => {
    expect(sizeText(4_250_000)).toBe('4,3 Mo');
    expect(progressText(5_000_000, 4_000_000)).toBe('4,0 sur 4,0 Mo');
    const now = new Date(2026, 11, 27, 18, 0);
    expect(lastCheckText(0, now)).toBe('Aucune vérification pour le moment');
    expect(lastCheckText(new Date(2026, 11, 27, 8, 5).getTime(), now)).toBe(
      'Dernière vérification aujourd’hui à 08:05',
    );
    expect(lastCheckText(new Date(2026, 11, 3, 8, 5).getTime(), now)).toBe(
      'Dernière vérification le 3 décembre à 08:05',
    );
  });

  it('explique chaque échec, même inconnu d’un site plus ancien', () => {
    expect(failureText(undefined)).toBeNull();
    expect(failureText('cancelled')).toContain('annulée');
    expect(failureText('nouveau' as 'network')).toBe('La mise à jour a échoué.');
  });
});

describe('notes de version', () => {
  it('attendent que l’APK contienne la release', () => {
    expect(includesRelease('1.1.0', '1.2.0')).toBe(false);
    expect(includesRelease('1.2.0', '1.2.0')).toBe(true);
    expect(includesRelease('1.10.0', '1.9.3')).toBe(true);
    expect(includesRelease('1.2.0+abcdef0', '1.2.0')).toBe(true);
    expect(includesRelease('1.2.1-nightly.abcdef0', '1.2.1')).toBe(false);
    expect(includesRelease('1.2.1-nightly.abcdef0', '1.2.0')).toBe(true);
    expect(includesRelease('', '1.2.0')).toBe(false);
  });
});

describe('proposition de mise à jour', () => {
  const state = (status: UpdateState['status'], versionCode = 12): UpdateState => ({
    status,
    installed: '1.1.0',
    nightly: false,
    waitsForRelease: false,
    candidate: {
      channel: 'release',
      versionName: '1.2.0',
      versionCode,
      size: 1,
      notes: '',
      publishedAt: '2026-12-27T08:00:00Z',
    },
    downloaded: 0,
    lastCheck: 0,
    canInstall: true,
    notifications: 'granted',
  });

  beforeEach(() => localStorage.clear());

  it('n’a lieu que pour une version prête ou à télécharger', () => {
    expect(candidateToPrompt(state('ready'))?.versionCode).toBe(12);
    expect(candidateToPrompt(state('available'))?.versionCode).toBe(12);
    expect(candidateToPrompt(state('downloading'))).toBeNull();
    expect(candidateToPrompt({ ...state('ready'), candidate: undefined })).toBeNull();
  });

  it('attend le lendemain après « Plus tard », sauf pour une version plus récente', () => {
    const today = new Date(2026, 11, 27, 18, 0);
    rememberPrompt(state('ready').candidate!, today);
    expect(candidateToPrompt(state('ready'), today)).toBeNull();
    expect(candidateToPrompt(state('ready', 13), today)?.versionCode).toBe(13);
    expect(candidateToPrompt(state('ready'), new Date(2026, 11, 28, 8, 0))?.versionCode).toBe(12);
  });
});
