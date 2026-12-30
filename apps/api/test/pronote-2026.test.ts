import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPronoteClient, type SavedSession } from '../src/integrations/pronote';

/**
 * Protocole de Pronote 2026 (patches/pawnote@1.6.2.patch) : vrai client pawnote, réponses HTTP factices
 * de la forme observée sur un espace 2026.2.9.
 */

const URL_PRONOTE = 'https://0000000a.index-education.net/pronote';
const CHALLENGE = '62FE367DCFEF799C5EDE5C9E042885D8';

const page = (end: string) => `<script>window.addEventListener("load", () => {
try{Start ({"h":5784030,"d":true,"a":6}${end} catch (e) {IE.sendLogFailStart (5784030, e)}});</script>
<a href="#">PRONOTE 2026.2.9 gestion de vie scolaire</a>`;

const date = { _T: 7, V: '31/08/2026' };
const PARAMETRES = {
  identifiantNav: 'NAV',
  General: {
    DomainesFrequences: [{ V: '[]' }, { V: '[1]' }, { V: '[2]' }],
    LibellesFrequences: ['', 'Q1', 'Q2'],
    versionPN: '2026.2.9',
    JourOuvre: date,
    PremierLundi: date,
    PremiereDate: date,
    DerniereDate: date,
    ListeHeuresFin: { V: [] },
    ListePeriodes: [],
    listeJoursFeries: { V: [] },
    PlacesParJour: 10,
  },
};

interface PronoteRequest {
  id: string;
  dataSec: { Signature?: Record<string, unknown>; data: Record<string, unknown> };
}

/** Répond à la page de connexion, puis à chaque fonction ; rend les requêtes reçues. */
function fakePronote(end: string, answers: Record<string, unknown>): PronoteRequest[] {
  const requests: PronoteRequest[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (!init.body) return new Response(page(end));
    const request = JSON.parse(String(init.body)) as PronoteRequest;
    requests.push(request);
    return Response.json({ dataSec: { data: answers[request.id] } });
  });
  return requests;
}

const md5 = (data: BufferSource) => crypto.subtle.digest('MD5', data);

async function decrypt(hex: string, key: string, iv: Uint8Array<ArrayBuffer>): Promise<string> {
  const data = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  const aes = await crypto.subtle.importKey(
    'raw',
    await md5(new TextEncoder().encode(key)),
    'AES-CBC',
    false,
    ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: await md5(iv) }, aes, data);
  return new TextDecoder().decode(plain);
}

afterEach(() => vi.unstubAllGlobals());

describe('Pronote 2026', () => {
  it.each([')}', ');}'])(
    'lit la page de connexion terminée par « %s » et chiffre le défi',
    async (end) => {
      const requests = fakePronote(end, {
        FonctionParametres: PARAMETRES,
        Identification: { alea: 'ALEA', modeCompMdp: 0, modeCompLog: 1, challenge: CHALLENGE },
        Authentification: { Acces: 1 },
      });
      await expect(
        getPronoteClient().loginPassword({
          url: URL_PRONOTE,
          kind: 'student',
          username: 'Eleve',
          password: 'Secret',
          deviceUUID: 'appareil',
        }),
      ).rejects.toMatchObject({ code: 'bad_credentials' });

      expect(requests.map((r) => r.id)).toEqual([
        'FonctionParametres',
        'Identification',
        'Authentification',
      ]);
      const iv = Uint8Array.from(atob(String(requests[0]!.dataSec.data.Uuid)), (c) =>
        c.charCodeAt(0),
      );
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ALEASecret'));
      const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const sent = String(requests[2]!.dataSec.data.challenge);
      expect(await decrypt(sent, `eleve${hex.toUpperCase()}`, iv)).toBe(CHALLENGE);
    },
  );

  it.each([
    [7, { N: '46#enfant', G: 4 }],
    [6, undefined],
  ])('espace %i : élève indiqué dans la signature', async (accountKind, membre) => {
    const requests = fakePronote(');}', {});
    const client = getPronoteClient();
    const session = client.restore({
      information: {
        url: URL_PRONOTE,
        id: 1,
        accountKind,
        aesIV: 'iv',
        aesKey: 'cle',
        skipEncryption: true,
        skipCompression: true,
        order: 1,
      },
      instance: { version: [2026, 2, 9] },
      user: { resources: [{ id: '46#enfant', name: 'Enfant' }] },
      resourceId: '46#enfant',
    } satisfies SavedSession);
    await client.discussions(session).catch(() => null);
    expect(requests[0]!.dataSec.Signature?.membre).toEqual(membre);
  });
});
