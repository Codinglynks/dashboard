/** Version, notes, manifeste et rétention des APK publiés : règles du workflow android.yml, sans entrée-sortie. */

/** Nightly gardées dans KV, la plus récente comprise. */
export const KEPT_NIGHTLIES = 5;
const NOTES_MAX = 4000;
/** Commits affichés par section dans l'application ; la GitHub Release les liste tous. */
export const APP_COMMITS = 15;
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
 * Une nightly porte la dernière release et le commit construit : 1.2.0+abcdef0.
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
  const release = latestReleaseTag(tags) ?? 'v0.0.0';
  return {
    channel: 'nightly',
    versionName: `${release.slice(1)}+${sha.slice(0, 7)}`,
    versionCode,
  };
}

/** Aperçu Cloudflare d'une branche : claude/essai devient https://claude-essai-<production>. */
export function previewUrl(production, branch) {
  const slug = branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return production.replace('https://', `https://${slug}-`);
}

/** Commit d'une nightly publiée, lu dans son nom de version. */
export function nightlyCommit(versionName) {
  return /[+.]([0-9a-f]{7,40})$/.exec(versionName)?.[1];
}

/** Adresse privée de GitHub : le seul co-auteur dont l'identifiant se déduit du message du commit. */
const CO_AUTHOR = /^co-authored-by:.*<(?:\d+\+)?([^@<>\s]+)@users\.noreply\.github\.com>\s*$/gim;

/** « Titre du commit (@auteur, @coauteur) », à partir d'un commit de l'API de GitHub. */
export function describeCommit({ commit, author }) {
  const people = [
    author ? `@${author.login}` : commit.author.name,
    ...[...commit.message.matchAll(CO_AUTHOR)].map(([, login]) => `@${login}`),
  ].map((name) => name.replace(/\[bot\]$/, ''));
  return `${commit.message.split('\n', 1)[0].trim()} (${[...new Set(people)].join(', ')})`;
}

/** Sections « Changements depuis … » ; une section sans commit n'est pas affichée. */
function changes(sections, max) {
  return sections
    .filter(({ commits }) => commits.length > 0)
    .map(({ since, commits }) => {
      const items = commits.slice(0, max);
      const others = commits.length - items.length;
      if (others > 0) items.push(others > 1 ? `et ${others} autres commits` : 'et 1 autre commit');
      return [`## Changements depuis ${since}`, '', ...items.map((item) => `- ${item}`)].join('\n');
    })
    .join('\n\n');
}

/** Notes écrites dans la release GitHub, sinon message du tag annoté, sinon commits par section. */
export function releaseNotes({ releaseBody = '', tagMessage = '', sections = [] }, max) {
  const written = releaseBody.replaceAll('\r\n', '\n').trim() || tagMessage.trim();
  return written || changes(sections, max) || 'Aucune note pour cette version.';
}

/** Notes du manifeste, ramenées à la limite acceptée par l'API. */
function shorten(notes) {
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
    notes: shorten(notes),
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
