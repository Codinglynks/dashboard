/** Releases et commits du dépôt GitHub (privé : jeton en lecture seule, voir docs/wiki/Configuration.md). */
import type { ReleaseDto } from '@panel/shared';

const API = 'https://api.github.com';
const TIMEOUT_MS = 8_000;
/** Première release : pas de version précédente à comparer, seuls les derniers commits sont repris. */
const FIRST_RELEASE_COMMITS = 50;

interface GithubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
}

interface GithubCommit {
  sha: string;
  commit: { message: string };
  parents: unknown[];
}

export interface GithubSource {
  repo: string;
  token: string;
}

export interface LatestRelease {
  release: Omit<ReleaseDto, 'commits'>;
  previousTag: string | null;
}

async function githubJson<T>(source: GithubSource, path: string): Promise<T> {
  const res = await fetch(`${API}/repos/${source.repo}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${source.token}`,
      'User-Agent': 'panel-api',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return (await res.json()) as T;
}

/** Dernière release publiée (ni brouillon, ni préversion) et le tag de la précédente. */
export async function fetchLatestRelease(source: GithubSource): Promise<LatestRelease | null> {
  const releases = await githubJson<GithubRelease[]>(source, '/releases?per_page=20');
  const [latest, previous] = releases
    .filter((r) => !r.draft && !r.prerelease && r.published_at)
    .sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!));
  if (!latest) return null;
  const version = latest.tag_name.replace(/^v(?=\d)/i, '');
  const title = latest.name?.trim() ?? '';
  return {
    release: {
      tag: latest.tag_name,
      version,
      title: title.replace(/^v(?=\d)/i, '') === version ? '' : title,
      notes: latest.body ?? '',
      publishedAt: latest.published_at!,
    },
    previousTag: previous?.tag_name ?? null,
  };
}

/** Commits d'une release, du plus récent au plus ancien, sans les commits de fusion. */
export async function fetchReleaseCommits(
  source: GithubSource,
  tag: string,
  previousTag: string | null,
): Promise<ReleaseDto['commits']> {
  const head = encodeURIComponent(tag);
  const commits = previousTag
    ? (
        await githubJson<{ commits: GithubCommit[] }>(
          source,
          `/compare/${encodeURIComponent(previousTag)}...${head}`,
        )
      ).commits.reverse()
    : await githubJson<GithubCommit[]>(
        source,
        `/commits?sha=${head}&per_page=${FIRST_RELEASE_COMMITS}`,
      );
  return commits
    .filter((c) => c.parents.length < 2)
    .map((c) => ({ sha: c.sha, title: c.commit.message.split('\n', 1)[0]!.trim() }));
}
