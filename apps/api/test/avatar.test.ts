import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, registerUser, resetDb } from './helpers';

// PNG 1 × 1 valide (signature et IHDR corrects).
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PNG_DATA_URL = `data:image/png;base64,${PNG_1X1}`;

beforeEach(() => resetDb(['user_avatars']));

describe('photo de profil', () => {
  it('dépose, lit, puis supprime la photo du compte connecté', async () => {
    const admin = await bootstrapAdmin('admin');

    const none = await admin.get('/api/account');
    expect(none.body.avatarVersion).toBeNull();

    const put = await admin.put('/api/account/avatar', { dataUrl: PNG_DATA_URL });
    expect(put.status).toBe(200);
    const version: string = put.body.avatarVersion;
    expect(typeof version).toBe('string');

    // Version reprise par le compte et par la session (en-tête, page Compte).
    expect((await admin.get('/api/account')).body.avatarVersion).toBe(version);
    const session = await admin.get('/api/auth/session');
    expect(session.body.user.avatarVersion).toBe(version);

    const img = await admin.raw('GET', '/api/account/avatar');
    expect(img.status).toBe(200);
    expect(img.headers.get('Content-Type')).toBe('image/png');
    expect(img.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const bytes = new Uint8Array(await img.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(Buffer.from(bytes).toString('base64')).toBe(PNG_1X1);

    // Un nouveau dépôt remplace l'ancien.
    const again = await admin.put('/api/account/avatar', { dataUrl: PNG_DATA_URL });
    expect(again.status).toBe(200);
    expect((await admin.get('/api/account')).body.avatarVersion).toBe(again.body.avatarVersion);

    const del = await admin.del('/api/account/avatar');
    expect(del.status).toBe(200);
    expect(del.body.avatarVersion).toBeNull();
    expect((await admin.get('/api/account')).body.avatarVersion).toBeNull();
    expect((await admin.get('/api/account/avatar')).status).toBe(404);
  });

  it('refuse un fichier dont la signature ne correspond pas au type déclaré', async () => {
    const admin = await bootstrapAdmin('admin');
    // Octets JPEG annoncés comme PNG.
    const res = await admin.put('/api/account/avatar', {
      dataUrl: 'data:image/png;base64,/9j/4AAQSkZJRgABAQ==',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_avatar');
  });

  it('refuse un type non prévu (GIF) et un texte qui n’est pas une image', async () => {
    const admin = await bootstrapAdmin('admin');
    const gif = await admin.put('/api/account/avatar', {
      dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
    });
    expect(gif.status).toBe(400);
    const text = await admin.put('/api/account/avatar', {
      dataUrl: 'data:text/html;base64,PGgxPg==',
    });
    expect(text.status).toBe(400);
  });

  it('refuse une image trop lourde', async () => {
    const admin = await bootstrapAdmin('admin');
    // Plus de 256 Ko une fois décodée : refusée avant tout décodage.
    const huge = `data:image/png;base64,${'A'.repeat(400_000)}`;
    const res = await admin.put('/api/account/avatar', { dataUrl: huge });
    expect(res.status).toBe(400);
    expect((await admin.get('/api/account/avatar')).status).toBe(404);
  });

  it("ne montre pas la photo d'un autre compte", async () => {
    const admin = await bootstrapAdmin('admin');
    expect((await admin.put('/api/account/avatar', { dataUrl: PNG_DATA_URL })).status).toBe(200);
    const alice: Client = await registerUser('alice');
    expect((await alice.get('/api/account/avatar')).status).toBe(404);
    expect((await alice.get('/api/account')).body.avatarVersion).toBeNull();
  });

  it('exige une session', async () => {
    const anonymous = new Client();
    expect((await anonymous.get('/api/account/avatar')).status).toBe(401);
    expect((await anonymous.put('/api/account/avatar', { dataUrl: PNG_DATA_URL })).status).toBe(
      401,
    );
  });
});
