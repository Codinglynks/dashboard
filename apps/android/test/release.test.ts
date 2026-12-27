import { describe, expect, it } from 'vitest';
import { ANDROID_APK_MAX_BYTES, ANDROID_NOTES_MAX, androidManifestSchema } from '@panel/shared';
import {
  assertNewer,
  buildManifest,
  describeCommit,
  latestReleaseTag,
  nightlyCommit,
  previewUrl,
  releaseNotes,
  resolveVersion,
  staleNightlies,
} from '../scripts/release-lib.mjs';

const sha = 'abcdef0123456789abcdef0123456789abcdef01';
const dev = { ref: 'refs/heads/dev', sha };

describe('site affiché', () => {
  it('aperçu Cloudflare de la branche', () => {
    const production = 'https://panel-web.exemple.workers.dev';
    expect(previewUrl(production, 'nightly')).toBe('https://nightly-panel-web.exemple.workers.dev');
    expect(previewUrl(production, 'claude/Essai_1')).toBe(
      'https://claude-essai-1-panel-web.exemple.workers.dev',
    );
  });
});

describe('version', () => {
  it('release : le tag sans « v »', () => {
    expect(resolveVersion({ ref: 'refs/tags/v1.2.0', runNumber: '57', sha, tags: [] })).toEqual({
      channel: 'release',
      versionName: '1.2.0',
      versionCode: 57,
    });
  });

  it('nightly : dernière release et sha court', () => {
    expect(
      resolveVersion({ ...dev, runNumber: '58', tags: ['v1.9.0', 'v1.10.0', 'nightly'] }),
    ).toEqual({ channel: 'nightly', versionName: '1.10.0+abcdef0', versionCode: 58 });
    expect(resolveVersion({ ...dev, runNumber: '1', tags: [] }).versionName).toBe('0.0.0+abcdef0');
  });

  it('le numéro augmente à chaque exécution, tous canaux confondus', () => {
    const refs = ['refs/heads/dev', 'refs/tags/v1.0.0', 'refs/heads/dev', 'refs/tags/v1.0.1'];
    const codes = refs.map(
      (ref, i) => resolveVersion({ ref, sha, runNumber: String(i + 1), tags: [] }).versionCode,
    );
    expect(codes).toEqual([1, 2, 3, 4]);
  });

  it('refuse un tag ou un numéro invalide', () => {
    for (const ref of ['refs/tags/v1.2', 'refs/tags/v1.2.0-rc1', 'refs/tags/nightly']) {
      expect(() => resolveVersion({ ref, runNumber: '1', sha, tags: [] })).toThrow('Tag');
    }
    expect(() => resolveVersion({ ...dev, runNumber: '', tags: [] })).toThrow('invalide');
  });

  it('compare les tags nombre par nombre', () => {
    expect(latestReleaseTag(['v1.10.0', 'v1.9.9', 'v0.99.0', 'vX', 'nightly'])).toBe('v1.10.0');
    expect(latestReleaseTag(['nightly'])).toBeUndefined();
  });
});

describe('manifeste', () => {
  it('est accepté par l’API et l’application', () => {
    for (const version of [
      { channel: 'release', versionName: '1.2.0', versionCode: 57 },
      { channel: 'nightly', versionName: '1.2.0+abcdef0', versionCode: 58 },
    ]) {
      const manifest = buildManifest({
        ...version,
        size: 4_000_000,
        sha256: 'a'.repeat(64),
        notes: releaseNotes({ sections: [{ since: 'v1.2.0', commits: ['Corriger'] }] }),
        date: new Date('2026-12-01T10:00:00Z'),
      });
      expect(androidManifestSchema.parse(manifest)).toEqual(manifest);
    }
  });

  it('refuse de publier une version déjà dépassée', () => {
    expect(() => assertNewer({ versionCode: 57 }, 57)).toThrow('57');
    expect(() => assertNewer({ versionCode: 58 }, 57)).toThrow('58');
    expect(() => assertNewer({ versionCode: 56 }, 57)).not.toThrow();
    expect(() => assertNewer(undefined, 1)).not.toThrow();
  });

  it('raccourcit les notes trop longues', () => {
    const apk = { channel: 'release', versionName: '1.2.0', versionCode: 1, size: 1, sha256: 'a' };
    const { notes } = buildManifest({ ...apk, notes: 'a'.repeat(9000), date: new Date() });
    expect(notes).toHaveLength(ANDROID_NOTES_MAX);
  });
});

describe('notes', () => {
  const commit = (message: string, login: string | null = 'claude') => ({
    commit: { message, author: { name: 'Camille' } },
    author: login ? { login } : null,
  });

  it('une section par version de départ, sans les sections vides', () => {
    const sections = [
      { since: 'v1.2.0', commits: ['Trois', 'Deux', 'Un'] },
      { since: 'la dernière nightly', commits: ['Trois'] },
    ];
    expect(releaseNotes({ sections })).toBe(
      '## Changements depuis v1.2.0\n\n- Trois\n- Deux\n- Un\n\n' +
        '## Changements depuis la dernière nightly\n\n- Trois',
    );
    expect(releaseNotes({ sections }, 2)).toContain('- Deux\n- et 1 autre commit\n');
    expect(releaseNotes({ sections }, 1)).toContain('- Trois\n- et 2 autres commits\n');
    expect(releaseNotes({ sections: [{ since: 'v1.2.0', commits: [] }] })).toBe(
      'Aucune note pour cette version.',
    );
  });

  it('nomme les contributeurs de chaque commit', () => {
    expect(describeCommit(commit('Corriger\n\nDétail'))).toBe('Corriger (@claude)');
    expect(describeCommit(commit('Bump x', 'dependabot[bot]'))).toBe('Bump x (@dependabot)');
    expect(describeCommit(commit('Corriger', null))).toBe('Corriger (Camille)');
    expect(
      describeCommit(
        commit(
          'Corriger\n\nCo-authored-by: A <12+alice@users.noreply.github.com>\n' +
            'Co-Authored-By: C <claude@users.noreply.github.com>\nCo-Authored-By: B <b@exemple.fr>',
        ),
      ),
    ).toBe('Corriger (@claude, @alice)');
  });

  it('retrouve le commit de la dernière nightly', () => {
    expect(nightlyCommit('1.2.0+abcdef0')).toBe('abcdef0');
    expect(nightlyCommit('1.0.1-nightly.52889cd')).toBe('52889cd');
  });

  it('les notes écrites passent avant le message du tag, puis les commits', () => {
    const sections = [{ since: 'v1.1.0', commits: ['Commit'] }];
    expect(
      releaseNotes({
        releaseBody: '## Nouveautés\r\n- Android\r\n',
        tagMessage: 'v1.2.0',
        sections,
      }),
    ).toBe('## Nouveautés\n- Android');
    expect(releaseNotes({ tagMessage: 'Nouveautés\n', sections })).toBe('Nouveautés');
    expect(releaseNotes({ releaseBody: ' ', sections })).toContain('- Commit');
  });
});

describe('rétention', () => {
  it('garde les nightly les plus récentes et toutes les releases', () => {
    const keys = [
      'nightly.json',
      'nightly/9.apk',
      'nightly/10.apk',
      'nightly/100.apk',
      'release/1.apk',
      'release.json',
    ];
    expect(staleNightlies(keys, 2)).toEqual(['nightly/9.apk']);
    expect(staleNightlies(keys)).toEqual([]);
  });

  it('refuse un APK trop lourd pour Workers KV', () => {
    const apk = {
      channel: 'release',
      versionName: '1.2.0',
      versionCode: 1,
      sha256: 'a',
      notes: '',
    };
    const date = new Date();
    expect(() => buildManifest({ ...apk, size: ANDROID_APK_MAX_BYTES + 1, date })).toThrow('lourd');
    expect(buildManifest({ ...apk, size: ANDROID_APK_MAX_BYTES, date }).size).toBe(
      ANDROID_APK_MAX_BYTES,
    );
  });
});
