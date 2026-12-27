/**
 * Dernière release du dépôt, gardée dans `app_state` : GitHub n'est relu qu'à intervalle régulier, et la dernière
 * valeur connue reste servie quand il ne répond pas.
 */
import type { ReleaseDto } from '@panel/shared';
import type { Bindings } from '../env';
import { fetchLatestRelease, fetchReleaseCommits, type GithubSource } from '../integrations/github';

const KEY = 'latest_release';
const TTL_MS = 10 * 60_000;

interface StoredRelease {
  checkedAt: number;
  release: ReleaseDto | null;
  /** Les commits n'ont pas pu être lus : à redemander à la prochaine vérification. */
  commitsMissing?: boolean;
}

function githubSource(env: Bindings): GithubSource | null {
  const repo = env.GITHUB_REPO?.trim();
  const token = env.GITHUB_TOKEN?.trim();
  return repo && token ? { repo, token } : null;
}

async function readStored(db: D1Database): Promise<StoredRelease | null> {
  const row = await db
    .prepare('SELECT value FROM app_state WHERE key = ?')
    .bind(KEY)
    .first<{ value: string }>();
  return row ? (JSON.parse(row.value) as StoredRelease) : null;
}

async function store(db: D1Database, value: StoredRelease): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(KEY, JSON.stringify(value), new Date().toISOString())
    .run();
}

/** `onError` reçoit les échecs de lecture de GitHub, qui ne font jamais échouer la requête. */
export async function getLatestRelease(
  env: Bindings,
  onError: (err: unknown) => void,
): Promise<ReleaseDto | null> {
  const source = githubSource(env);
  if (!source) return null;
  const stored = await readStored(env.DB);
  if (stored && Date.now() - stored.checkedAt < TTL_MS) return stored.release;

  const next: StoredRelease = { checkedAt: Date.now(), release: stored?.release ?? null };
  if (stored?.commitsMissing) next.commitsMissing = true;
  try {
    const latest = await fetchLatestRelease(source);
    if (!latest) {
      next.release = null;
      delete next.commitsMissing;
    } else {
      const known =
        stored?.release?.tag === latest.release.tag && !stored.commitsMissing
          ? stored.release.commits
          : null;
      next.release = { ...latest.release, commits: known ?? [] };
      next.commitsMissing = !known;
      if (!known) {
        next.release.commits = await fetchReleaseCommits(
          source,
          latest.release.tag,
          latest.previousTag,
        );
        next.commitsMissing = false;
      }
    }
  } catch (err) {
    onError(err);
  }
  await store(env.DB, next);
  return next.release;
}

export async function isReleaseUnread(
  db: D1Database,
  userId: string,
  release: ReleaseDto,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT created_at, release_seen FROM users WHERE id = ?')
    .bind(userId)
    .first<{ created_at: string; release_seen: string | null }>();
  return (
    row !== null &&
    row.release_seen !== release.tag &&
    Date.parse(row.created_at) < Date.parse(release.publishedAt)
  );
}

export async function markReleaseSeen(db: D1Database, userId: string, tag: string): Promise<void> {
  await db.prepare('UPDATE users SET release_seen = ? WHERE id = ?').bind(tag, userId).run();
}
