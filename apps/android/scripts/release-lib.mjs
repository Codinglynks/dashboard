/** Version, notes, manifeste et rétention des APK publiés : règles du workflow android.yml, sans entrée-sortie. */

/** Nightly gardées dans KV, la plus récente comprise. */
export const KEPT_NIGHTLIES = 5;
const NOTES_MAX = 4000;
/** Limite d'une valeur dans Workers KV, aussi vérifiée par l'application. */
const APK_MAX_BYTES = 25 * 1024 * 1024;
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Dernier tag vX.Y.Z, comparé nombre par nombre (v1.10.0 suit v1.9.0). */
export function latestReleaseTag(tags) {
  const parse = (tag) => RELEASE_TAG.exec(tag)?.slice(1).map(Number);
  return tags
    .filter((tag) => parse(tag))
    .sort((a, b) => {
      const [x, y] = [parse(a), parse(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })
    .at(-1);
}

/**
 * `versionCode` est le numéro d'exécution du workflow : il augmente à chaque lancement, quel que soit le canal.
 * Une nightly porte la version corrective qui suivra la dernière release.
 */
export function resolveVersion({ ref, runNumber, sha, tags }) {
  const versionCode = Number(runNumber);
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    throw new Error(`Numéro d'exécution invalide : ${runNumber}`);
  }
  if (ref.startsWith('refs/tags/')) {
    const tag = ref.slice('refs/tags/'.length);
    if (!RELEASE_TAG.test(tag)) throw new Error(`Tag de release invalide : ${tag}`);
    return { channel: 'release', versionName: tag.slice(1), versionCode };
  }
  const [major, minor, patch] = (RELEASE_TAG.exec(latestReleaseTag(tags) ?? 'v0.0.0') ?? [])
    .slice(1)
    .map(Number);
  return {
    channel: 'nightly',
    versionName: `${major}.${minor}.${patch + 1}-nightly.${sha.slice(0, 7)}`,
    versionCode,
  };
}

/** Notes écrites dans la release GitHub, sinon message du tag annoté, sinon liste des commits. */
export function releaseNotes({ releaseBody = '', tagMessage = '', commits = [] }) {
  const written = releaseBody.replaceAll('\r\n', '\n').trim() || tagMessage.trim();
  const notes = written || commits.map((subject) => `- ${subject}`).join('\n');
  if (!notes) return 'Aucune note pour cette version.';
  return notes.length > NOTES_MAX ? `${notes.slice(0, NOTES_MAX - 1)}…` : notes;
}

export function buildManifest({ channel, versionName, versionCode, size, sha256, notes, date }) {
  if (size > APK_MAX_BYTES) throw new Error(`APK trop lourd pour Workers KV : ${size} octets.`);
  return {
    channel,
    versionName,
    versionCode,
    size,
    sha256,
    notes,
    publishedAt: date.toISOString(),
  };
}

/** Refuse de remplacer une version par une plus ancienne (workflow relancé ou renommé, compteur remis à zéro). */
export function assertNewer(published, versionCode) {
  if (published && published.versionCode >= versionCode) {
    throw new Error(
      `versionCode ${versionCode} n'est pas supérieur à celui déjà publié (${published.versionCode}).`,
    );
  }
}

/** Clés `nightly/<versionCode>.apk` à supprimer : toutes sauf les plus récentes. Les releases ne sont pas touchées. */
export function staleNightlies(keys, kept = KEPT_NIGHTLIES) {
  return keys
    .map((key) => ({ key, code: Number(/^nightly\/(\d+)\.apk$/.exec(key)?.[1] ?? NaN) }))
    .filter(({ code }) => !Number.isNaN(code))
    .sort((a, b) => b.code - a.code)
    .slice(kept)
    .map(({ key }) => key);
}
