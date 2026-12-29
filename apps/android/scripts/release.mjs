#!/usr/bin/env node
/**
 * Étapes du workflow android.yml :
 *   release.mjs version                     # channel, version-name et version-code dans $GITHUB_OUTPUT
 *   release.mjs notes <manifeste publié>    # notes.md (GitHub Release) et app-notes.md (application, plus court)
 *   release.mjs manifest <apk> <notes>      # manifeste du canal, sur la sortie standard
 *   release.mjs check <manifeste publié>    # échoue si la version publiée est aussi récente
 *   release.mjs stale <fichier de clés>     # nightly à supprimer, une clé par ligne
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  APP_COMMITS,
  assertNewer,
  buildManifest,
  describeCommit,
  latestReleaseTag,
  nightlyCommit,
  releaseNotes,
  resolveVersion,
  staleNightlies,
} from './release-lib.mjs';

const [command, ...args] = process.argv.slice(2);
const { GITHUB_REF, GITHUB_RUN_NUMBER, GITHUB_OUTPUT, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
const git = (...params) => execFileSync('git', params, { encoding: 'utf8' }).trim();
// Pas GITHUB_SHA : pour une nightly, c'est le dernier commit de main et non celui de dev.
const sha = git('rev-parse', 'HEAD');
const lines = (text) => text.split('\n').filter(Boolean);
const tags = () => lines(git('tag', '--list', 'v*'));
const version = () =>
  resolveVersion({ ref: GITHUB_REF, runNumber: GITHUB_RUN_NUMBER, sha, tags: tags() });

/** `base`, ou le même commit (contenu et date) dans l'historique construit si celui-ci a été réécrit depuis. */
function baseInHistory(base) {
  try {
    git('merge-base', base, GITHUB_SHA);
    return base;
  } catch {
    // Aucun ancêtre commun, ou commit disparu.
  }
  try {
    const wanted = git('log', '-1', '--format=%T %ct', base);
    const same = lines(git('log', '--format=%T %ct %H', GITHUB_SHA)).find((line) =>
      line.startsWith(`${wanted} `),
    );
    return same?.split(' ')[2];
  } catch {
    return undefined;
  }
}

/** Commits de `since` à la version construite, du plus récent au plus ancien, sans les fusions. */
async function commitsSince(since) {
  const base = baseInHistory(since);
  if (!base) {
    console.log(
      `::warning::${since} est introuvable dans l'historique : ses commits manquent aux notes.`,
    );
    return [];
  }
  const commits = [];
  for (let page = 1; ; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPOSITORY}/compare/${base}...${sha}?per_page=100&page=${page}`,
      { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${GH_TOKEN}` } },
    );
    if (!res.ok) throw new Error(`GitHub ${res.status} : ${await res.text()}`);
    const batch = (await res.json()).commits;
    commits.push(...batch);
    if (batch.length < 100) break;
  }
  return commits
    .filter(({ parents }) => parents.length < 2)
    .reverse()
    .map(describeCommit);
}

async function notes(publishedFile) {
  const { channel, versionName } = version();
  const tag = `v${versionName}`;
  const annotated = channel === 'release' && git('cat-file', '-t', tag) === 'tag';
  const release = latestReleaseTag(tags().filter((other) => other !== tag));
  const sections = [];
  if (release) sections.push({ since: release, commits: await commitsSince(release) });
  if (channel === 'nightly' && existsSync(publishedFile)) {
    const last = nightlyCommit(JSON.parse(readFileSync(publishedFile, 'utf8')).versionName);
    sections.push({ since: 'la dernière nightly', commits: await commitsSince(last) });
  }
  return {
    releaseBody: channel === 'release' ? process.env.RELEASE_BODY : '',
    tagMessage: annotated
      ? git('tag', '--list', '--format=%(contents:subject)%0a%0a%(contents:body)', tag)
      : '',
    sections,
  };
}

switch (command) {
  case 'version': {
    const { channel, versionName, versionCode } = version();
    const output = `channel=${channel}\nversion-name=${versionName}\nversion-code=${versionCode}\n`;
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, output);
    process.stdout.write(output);
    break;
  }
  case 'notes': {
    const content = await notes(args[0]);
    writeFileSync('notes.md', `${releaseNotes(content)}\n`);
    writeFileSync('app-notes.md', `${releaseNotes(content, APP_COMMITS)}\n`);
    break;
  }
  case 'manifest': {
    const [apk, notesFile] = args;
    const content = readFileSync(apk);
    const manifest = buildManifest({
      ...version(),
      size: content.byteLength,
      sha256: createHash('sha256').update(content).digest('hex'),
      notes: readFileSync(notesFile, 'utf8').trim(),
      date: new Date(),
    });
    console.log(JSON.stringify(manifest));
    break;
  }
  case 'check': {
    const [published] = args;
    if (existsSync(published)) {
      assertNewer(JSON.parse(readFileSync(published, 'utf8')), version().versionCode);
    }
    break;
  }
  case 'stale':
    for (const key of staleNightlies(lines(readFileSync(args[0], 'utf8')))) console.log(key);
    break;
  default:
    console.error(`Commande inconnue : ${command ?? '(aucune)'}`);
    process.exit(1);
}
