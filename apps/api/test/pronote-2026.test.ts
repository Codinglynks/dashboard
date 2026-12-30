import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPronoteClient, type SavedSession } from '../src/integrations/pronote';

/**
 * Protocole de Pronote 2026 (patches/pawnote@1.6.2.patch) : vrai client pawnote, réponses HTTP factices
 * de la forme observée sur un espace 2026.2.9.
 */

const URL_PRONOTE = 'https://0000000a.index-education.net/pronote';
const CHALLENGE = '62FE367DCFEF799C5EDE5C9E042885D8';

const page = (end: string) => `<script>window.addEventListener("load", () => {
try{Start ({"h":5784030,"d":true,"a":6})${end} catch (e) {IE.sendLogFailStart (5784030, e)}});</script>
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
  it.each([
    // Fin de page, identifiant et mot de passe saisis, modes « sans casse » de l'espace, clé attendue.
    ['}', 'Eleve', 'Secret', 1, 0, 'eleve', 'Secret'],
    [';}', 'Eleve', 'Secret', 0, 1, 'Eleve', 'secret'],
    [';}', 'Loé', ' Été ', 1, 0, 'loé', 'Été'],
    // Identifiant rendu par Pronote, différent de la saisie.
    [';}', 'l.nom', 'Secret', 1, 0, 'lnom', 'Secret', 'LNOM'],
  ] as const)(
    'connexion : page terminée par « %s », identifiant « %s », mot de passe « %s »',
    async (end, username, password, modeCompLog, modeCompMdp, login, secret, rendu?: string) => {
      const requests = fakePronote(end, {
        FonctionParametres: PARAMETRES,
        Identification: {
          alea: 'ALEA',
          modeCompMdp,
          modeCompLog,
          login: rendu,
          challenge: CHALLENGE,
        },
        Authentification: { Acces: 1 },
      });
      await expect(
        getPronoteClient().loginPassword({
          url: URL_PRONOTE,
          kind: 'student',
          username,
          password,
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
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ALEA${secret}`));
      const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const sent = String(requests[2]!.dataSec.data.challenge);
      expect(await decrypt(sent, `${login}${hex.toUpperCase()}`, iv)).toBe(CHALLENGE);
    },
  );

  describe('QR code', () => {
    const hex = (data: ArrayBuffer) =>
      [...new Uint8Array(data)].map((b) => b.toString(16).padStart(2, '0')).join('');
    /** Comme Pronote : AES-CBC, clé MD5 du code, vecteur nul. */
    async function encrypt(text: string, pin: string): Promise<string> {
      const key = await crypto.subtle.importKey(
        'raw',
        await md5(new TextEncoder().encode(pin)),
        'AES-CBC',
        false,
        ['encrypt'],
      );
      const iv = new Uint8Array(16);
      const data = new TextEncoder().encode(text);
      return hex(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, data));
    }
    const link = async (pin: string) =>
      getPronoteClient().loginQr({
        url: URL_PRONOTE,
        kind: 'student',
        login: await encrypt('Loé.NOM', '1234'),
        jeton: await encrypt('JETON', '1234'),
        pin,
        deviceUUID: 'appareil',
      });

    it('se connecte avec l’identifiant et le jeton déchiffrés', async () => {
      const requests = fakePronote(';}', {
        FonctionParametres: PARAMETRES,
        Identification: { alea: 'ALEA', modeCompMdp: 0, modeCompLog: 1, challenge: CHALLENGE },
        Authentification: { Acces: 1 },
      });
      await expect(link('1234')).rejects.toMatchObject({ code: 'qr_refused' });
      expect(requests[1]!.dataSec.data).toMatchObject({
        identifiant: 'Loé.NOM',
        demandeConnexionAppliMobile: true,
        demandeConnexionAppliMobileJeton: true,
        uuidAppliMobile: 'appareil',
      });
      const iv = Uint8Array.from(atob(String(requests[0]!.dataSec.data.Uuid)), (c) =>
        c.charCodeAt(0),
      );
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ALEAJETON'));
      const sent = String(requests[2]!.dataSec.data.challenge);
      expect(await decrypt(sent, `loé.nom${hex(hash).toUpperCase()}`, iv)).toBe(CHALLENGE);
    });

    it('refuse un mauvais code sans appeler Pronote', async () => {
      const requests = fakePronote(';}', {});
      await expect(link('4321')).rejects.toMatchObject({ code: 'qr_refused' });
      expect(requests).toHaveLength(0);
    });
  });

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
