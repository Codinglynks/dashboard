import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, registerUser, resetDb, userIdOf } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';

/**
 * Endpoints de données École Directe utilisés par l'interface reprise d'Ecole Directe Plus.
 * École Directe est simulé (mocks.ts) : aucune requête réseau réelle.
 */

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  mock = installFetchMock(edHandler(ed));
});
afterEach(() => mock.restore());

async function linked(): Promise<Client> {
  const admin = await bootstrapAdmin('admin');
  const res = await admin.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
  });
  expect(res.status).toBe(200);
  return admin;
}

const edCalls = () => mock.calls.filter((c) => c.url.origin === 'https://api.ecoledirecte.com');

describe('accès et isolation', () => {
  it('refuse sans session', async () => {
    const anon = new Client();
    expect((await anon.get('/api/ecoledirecte/notes')).status).toBe(401);
  });

  it('répond 404 ed_not_linked quand École Directe n’est pas rattaché', async () => {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.get('/api/ecoledirecte/homework');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ed_not_linked');
    expect(edCalls()).toHaveLength(0);
  });

  it('n’utilise que le compte de l’utilisateur de la session', async () => {
    await linked();
    const other = await registerUser('bob');
    const res = await other.get('/api/ecoledirecte/messages');
    expect(res.status).toBe(404);
  });
});

describe('lecture des données', () => {
  it('notes : renvoie périodes / notes / paramétrage filtrés', async () => {
    const admin = await linked();
    const res = await admin.get('/api/ecoledirecte/notes');
    expect(res.status).toBe(200);
    expect(res.body.notes).toHaveLength(3);
    expect(res.body.notes[0]).toMatchObject({ devoir: 'DS 1', valeur: '15,5', coef: '2' });
    expect(Array.isArray(res.body.periodes)).toBe(true);
    expect(res.body.parametrage).toEqual({});
  });

  it('timeline : ne garde que les champs autorisés et enregistre le jeton renouvelé', async () => {
    const admin = await linked();
    const res = await admin.get('/api/ecoledirecte/timeline');
    expect(res.status).toBe(200);
    expect(res.body.timeline[0]).toEqual({
      date: '2026-11-27',
      typeElement: 'Note',
      titre: 'Nouvelle évaluation',
      contenu: 'Mathématiques',
    });
    // L'appel suivant présente le jeton renouvelé par la réponse précédente.
    await admin.get('/api/ecoledirecte/schoollife');
    expect(ed.dataCalls.at(-1)?.token).toBe('token-renewed');
  });

  it('cahier de texte : liste à venir et détail d’un jour', async () => {
    const admin = await linked();
    const list = await admin.get('/api/ecoledirecte/homework');
    expect(list.status).toBe(200);
    expect(Object.keys(list.body.days)).toEqual(['2099-12-01', '2099-12-02']);
    expect(list.body.days['2099-12-01'][0]).toMatchObject({ idDevoir: 111, effectue: false });

    const day = await admin.get('/api/ecoledirecte/homework/2099-12-01');
    expect(day.status).toBe(200);
    expect(day.body.date).toBe('2099-12-01');
    expect(day.body.matieres[0].aFaire.idDevoir).toBe(111);
    expect(day.body.matieres[0].aFaire.documents).toEqual([]);
  });

  it('refuse une date mal formée', async () => {
    const admin = await linked();
    expect((await admin.get('/api/ecoledirecte/homework/..%2F..%2Flogin')).status).toBe(400);
    expect((await admin.get('/api/ecoledirecte/homework/2026-1-1')).status).toBe(400);
  });

  it('emploi du temps : cours au format École Directe, période limitée à 14 jours', async () => {
    const admin = await linked();
    const ok = await admin.get(
      '/api/ecoledirecte/timetable/courses?start=2026-12-07&end=2026-12-13',
    );
    expect(ok.status).toBe(200);
    expect(ok.body.courses[0]).toMatchObject({
      start_date: '2026-12-07 08:00',
      matiere: 'MATHEMATIQUES',
      salle: 'B12',
    });
    const tooLong = await admin.get(
      '/api/ecoledirecte/timetable/courses?start=2026-12-01&end=2026-12-31',
    );
    expect(tooLong.status).toBe(400);
  });

  it('messagerie : liste, contenu, validation des paramètres', async () => {
    const admin = await linked();
    const list = await admin.get('/api/ecoledirecte/messages?folder=received&classeur=0');
    expect(list.status).toBe(200);
    expect(list.body.classeurs).toEqual([{ id: 7, libelle: 'Profs' }]);
    expect(list.body.messages.received[0].from).toEqual({ name: 'M. Durand', role: 'P' });
    // Compte élève : messagerie de l'élève.
    expect(ed.dataCalls.at(-1)?.path).toBe('/v3/eleves/4242/messages.awp');
    expect(ed.dataCalls.at(-1)?.payload.anneeMessages).toMatch(/^\d{4}-\d{4}$/);

    const msg = await admin.get('/api/ecoledirecte/messages/501?mode=destinataire');
    expect(msg.status).toBe(200);
    expect(msg.body.content).toBe(btoa('<p>Bonjour</p>'));
    expect(msg.body.files[0]).toMatchObject({ id: 9, type: 'PIECE_JOINTE' });

    expect((await admin.get('/api/ecoledirecte/messages?folder=autre')).status).toBe(400);
    expect((await admin.get('/api/ecoledirecte/messages/abc')).status).toBe(400);
  });

  it('messagerie parent : utilise la messagerie de la famille', async () => {
    ed.typeCompte = '1';
    ed.students = [{ id: 77, prenom: 'Léa', nom: 'Dupont' }];
    const admin = await linked();
    await admin.get('/api/ecoledirecte/messages');
    expect(ed.dataCalls.at(-1)?.path).toBe('/v3/familles/4242/messages.awp');
  });

  it('vie scolaire et documents', async () => {
    const admin = await linked();
    const life = await admin.get('/api/ecoledirecte/schoollife');
    expect(life.status).toBe(200);
    expect(life.body.absencesRetards[0]).toMatchObject({ typeElement: 'Retard', justifie: true });
    const docs = await admin.get('/api/ecoledirecte/documents?year=');
    expect(docs.status).toBe(200);
    expect(docs.body.administratifs[0].libelle).toBe('Certificat de scolarité');
    expect((await admin.get('/api/ecoledirecte/documents?year=2026')).status).toBe(400);
  });
});

describe('actions', () => {
  it('devoir fait : met à jour École Directe et la tâche dérivée', async () => {
    const admin = await linked();
    const derived = await admin.post('/api/ecoledirecte/homework/111/task', {
      date: '2099-12-01',
      subject: 'MATHEMATIQUES',
    });
    expect(derived.status).toBe(200);
    const res = await admin.put('/api/ecoledirecte/homework/done', { done: [111], notDone: [] });
    expect(res.status).toBe(200);
    const put = edCalls().find((c) => c.url.searchParams.get('verbe') === 'put');
    const payload = JSON.parse(new URLSearchParams(put!.body).get('data')!);
    expect(payload).toEqual({ idDevoirsEffectues: [111], idDevoirsNonEffectues: [] });
    const userId = await userIdOf('admin');
    const task = await env.DB.prepare(
      "SELECT status FROM tasks WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ?",
    )
      .bind(userId, '4242:111')
      .first<{ status: string }>();
    expect(task?.status).toBe('done');

    const undo = await admin.put('/api/ecoledirecte/homework/done', { done: [], notDone: [111] });
    expect(undo.status).toBe(200);
    const again = await env.DB.prepare(
      "SELECT status FROM tasks WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ?",
    )
      .bind(userId, '4242:111')
      .first<{ status: string }>();
    expect(again?.status).toBe('todo');
  });

  it('refuse une liste vide ou des identifiants invalides', async () => {
    const admin = await linked();
    expect((await admin.put('/api/ecoledirecte/homework/done', {})).status).toBe(400);
    expect((await admin.put('/api/ecoledirecte/homework/done', { done: ['1; DROP'] })).status).toBe(
      400,
    );
  });

  it('actions de messagerie : seules les actions prévues sont envoyées', async () => {
    const admin = await linked();
    for (const [path, action] of [
      ['unread', 'marquerCommeNonLu'],
      ['archive', 'archiver'],
      ['unarchive', 'desarchiver'],
      ['delete', 'supprimer'],
    ] as const) {
      const res = await admin.post(`/api/ecoledirecte/messages/${path}`, { ids: [501] });
      expect(res.status).toBe(200);
      expect(ed.dataCalls.at(-1)?.payload).toMatchObject({ action, ids: [501] });
    }
    const move = await admin.post('/api/ecoledirecte/messages/move', { ids: [501], folderId: 7 });
    expect(move.status).toBe(200);
    expect(ed.dataCalls.at(-1)?.payload).toMatchObject({
      action: 'deplacer',
      ids: ['501:-1'],
      idClasseur: 7,
    });
    expect((await admin.post('/api/ecoledirecte/messages/archive', { ids: [] })).status).toBe(400);
  });

  it('classeurs : création, renommage, suppression', async () => {
    const admin = await linked();
    const created = await admin.post('/api/ecoledirecte/folders', { name: 'Sorties' });
    expect(created.status).toBe(200);
    expect(created.body.folder).toEqual({ id: 8, libelle: 'Sorties' });
    expect((await admin.patch('/api/ecoledirecte/folders/8', { name: 'Voyages' })).status).toBe(
      200,
    );
    expect(ed.dataCalls.at(-1)?.path).toBe('/v3/messagerie/classeur/8.awp');
    expect((await admin.del('/api/ecoledirecte/folders/8')).status).toBe(200);
    expect((await admin.post('/api/ecoledirecte/folders', { name: '' })).status).toBe(400);
  });
});

describe('envoi de messages', () => {
  const message = {
    recipients: [{ type: 'P', id: 31 }],
    subject: 'Absence',
    body: 'Bonjour <b>à tous</b>\nMerci & bonne journée',
  };
  const sends = () => ed.dataCalls.filter((c) => c.search.includes('verbe=post'));

  it('destinataires : enseignants et personnels, sans leurs coordonnées', async () => {
    const admin = await linked();
    const res = await admin.get('/api/ecoledirecte/messages/recipients');
    expect(res.status).toBe(200);
    expect(res.body.recipients).toEqual([
      { type: 'P', id: 31, name: 'M. DURAND', detail: 'MATHEMATIQUES' },
      { type: 'P', id: 32, name: 'Mme ROY', detail: null },
      { type: 'A', id: 31, name: 'Mme LEGRAND', detail: 'CPE' },
    ]);
  });

  it('une catégorie refusée par l’établissement n’expire pas la session', async () => {
    const admin = await linked();
    ed.contactsForbidden = ['personnels'];
    const res = await admin.get('/api/ecoledirecte/messages/recipients');
    expect(res.body.recipients).toHaveLength(2);
    expect((await admin.get('/api/ecoledirecte/status')).body.needsReauth).toBe(false);
  });

  it('envoie au contact choisi, texte échappé, sans rien journaliser du message', async () => {
    const admin = await linked();
    const res = await admin.post('/api/ecoledirecte/messages/send', message);
    expect(res.status).toBe(201);
    expect(sends()).toHaveLength(1);
    const { path, payload } = sends()[0]!;
    expect(path).toBe('/v3/eleves/4242/messages.awp');
    const sent = payload.message;
    expect(sent.subject).toBe('Absence');
    expect(sent.groupesDestinataires).toHaveLength(1);
    expect(sent.groupesDestinataires[0].selection).toEqual({ type: 'P' });
    expect(sent.groupesDestinataires[0].destinataires).toEqual([
      expect.objectContaining({ id: 31, nom: 'DURAND', type: 'P', to_cc_cci: 'to' }),
    ]);
    const html = new TextDecoder().decode(
      Uint8Array.from(atob(sent.content), (c) => c.charCodeAt(0)),
    );
    expect(html).toBe('<p>Bonjour &lt;b&gt;à tous&lt;/b&gt;</p><p>Merci &amp; bonne journée</p>');
    const logs = await env.DB.prepare("SELECT * FROM logs WHERE event = 'ed_message_sent'").all();
    expect(logs.results).toHaveLength(1);
    expect(JSON.stringify(logs.results)).not.toMatch(/Absence|DURAND|Bonjour/);
  });

  it('refuse un destinataire hors de la liste, sans rien envoyer', async () => {
    const admin = await linked();
    const res = await admin.post('/api/ecoledirecte/messages/send', {
      ...message,
      recipients: [
        { type: 'P', id: 31 },
        { type: 'A', id: 999 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('unknown_recipient');
    expect(sends()).toHaveLength(0);
  });

  it('valide le message', async () => {
    const admin = await linked();
    for (const bad of [
      { recipients: [] },
      { subject: ' ' },
      { body: '' },
      { recipients: [{ type: 'E', id: 1 }] },
    ]) {
      const res = await admin.post('/api/ecoledirecte/messages/send', { ...message, ...bad });
      expect(res.status).toBe(400);
    }
    expect(sends()).toHaveLength(0);
  });

  it('signale un refus d’École Directe sans expirer la session', async () => {
    const admin = await linked();
    for (const code of [403, 512]) {
      ed.sendCodes = [code];
      const res = await admin.post('/api/ecoledirecte/messages/send', message);
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('ed_send_refused');
    }
    expect((await admin.get('/api/ecoledirecte/status')).body.needsReauth).toBe(false);
  });

  it('jeton expiré à l’envoi : reconnexion, puis envoi au même destinataire', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
      rememberPassword: true,
    });
    ed.sendCodes = [520];
    const res = await admin.post('/api/ecoledirecte/messages/send', message);
    expect(res.status).toBe(201);
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.payload.message.groupesDestinataires).toEqual(
      sends()[0]!.payload.message.groupesDestinataires,
    );
  });
});

describe('téléchargement', () => {
  it('relaie le fichier en pièce jointe, sans interprétation par le navigateur', async () => {
    const admin = await linked();
    const res = await admin.raw(
      'GET',
      '/api/ecoledirecte/files/PIECE_JOINTE/9?name=autorisation.pdf',
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toContain('filename="autorisation.pdf"');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toBe('%PDF-1.4 contenu');
    const call = edCalls().find((c) => c.url.pathname === '/v3/telechargement.awp')!;
    expect(call.url.searchParams.get('fichierId')).toBe('9');
    expect(call.url.searchParams.get('leTypeDeFichier')).toBe('PIECE_JOINTE');
  });

  it('refuse un type ou un identifiant de fichier invalide', async () => {
    const admin = await linked();
    expect((await admin.raw('GET', '/api/ecoledirecte/files/piece/9')).status).toBe(400);
    expect((await admin.raw('GET', '/api/ecoledirecte/files/PIECE_JOINTE/a%20b')).status).toBe(400);
  });
});

describe('jeton expiré', () => {
  it('répond 409 reauth_required et marque le compte à reconnecter', async () => {
    const admin = await linked();
    ed.tokenValid = false;
    const res = await admin.get('/api/ecoledirecte/notes');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.needsReauth).toBe(true);
    // Plus aucun appel à École Directe tant que l'utilisateur ne s'est pas reconnecté.
    const before = edCalls().length;
    expect((await admin.get('/api/ecoledirecte/messages')).status).toBe(409);
    expect(edCalls().length).toBe(before);
  });
});

describe('mot de passe enregistré (opt-in)', () => {
  async function linkedRemembering(): Promise<Client> {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
      rememberPassword: true,
    });
    expect(res.status).toBe(200);
    return admin;
  }

  it('n’enregistre rien sans la case cochée', async () => {
    const admin = await linked();
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(false);
  });

  it('se reconnecte seul quand le jeton expire, sans stocker le mot de passe en clair', async () => {
    const admin = await linkedRemembering();
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(true);
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM identities').all()).results);
    expect(dump).not.toContain(ed.password);

    ed.tokenValid = false;
    const logins = ed.logins.length;
    const res = await admin.get('/api/ecoledirecte/notes');
    expect(res.status).toBe(200);
    expect(ed.logins.length).toBe(logins + 1);
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.needsReauth).toBe(false);
    expect(status.body.passwordSaved).toBe(true);
  });

  it('oublie un mot de passe refusé par École Directe et demande une reconnexion', async () => {
    const admin = await linkedRemembering();
    ed.password = 'nouveau-mot-de-passe';
    ed.tokenValid = false;
    const res = await admin.get('/api/ecoledirecte/notes');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.needsReauth).toBe(true);
    expect(status.body.passwordSaved).toBe(false);
    // Une seule tentative : pas d'essais répétés qui verrouilleraient le compte.
    const logins = ed.logins.length;
    expect((await admin.get('/api/ecoledirecte/messages')).status).toBe(409);
    expect(ed.logins.length).toBe(logins);
  });

  it('peut être oublié, et une reconnexion sans la case l’efface', async () => {
    const admin = await linkedRemembering();
    expect((await admin.del('/api/ecoledirecte/password')).status).toBe(200);
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(false);

    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
      rememberPassword: true,
    });
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(true);
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(false);
  });
});
