#!/usr/bin/env node
/**
 * Étapes du workflow android.yml :
 *   release.mjs version                     # channel, version-name et version-code dans $GITHUB_OUTPUT
 *   release.mjs notes                       # notes de version, sur la sortie standard
 *   release.mjs manifest <apk> <notes.md>   # manifeste du canal, sur la sortie standard
 *   release.mjs check <manifeste publié>    # échoue si la version publiée est aussi récente
 *   release.mjs stale <fichier de clés>     # nightly à supprimer, une clé par ligne
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import {
  assertNewer,
  buildManifest,
  latestReleaseTag,
  releaseNotes,
  resolveVersion,
  staleNightlies,
} from './release-lib.mjs';

const [command, ...args] = process.argv.slice(2);
const { GITHUB_REF, GITHUB_SHA, GITHUB_RUN_NUMBER, GITHUB_OUTPUT } = process.env;
const git = (...params) => execFileSync('git', params, { encoding: 'utf8' }).trim();
const lines = (text) => text.split('\n').filter(Boolean);
const tags = () => lines(git('tag', '--list', 'v*'));
const version = () =>
  resolveVersion({ ref: GITHUB_REF, runNumber: GITHUB_RUN_NUMBER, sha: GITHUB_SHA, tags: tags() });

function notes() {
  const { channel, versionName } = version();
  const tag = `v${versionName}`;
  const annotated = channel === 'release' && git('cat-file', '-t', tag) === 'tag';
  const previous =
    channel === 'release'
      ? latestReleaseTag(tags().filter((other) => other !== tag))
      : git('tag', '--list', 'nightly') || latestReleaseTag(tags());
  const range = previous ? [`${previous}..${GITHUB_SHA}`] : [GITHUB_SHA];
  return releaseNotes({
    releaseBody: channel === 'release' ? process.env.RELEASE_BODY : '',
    tagMessage: annotated
      ? git('tag', '--list', '--format=%(contents:subject)%0a%0a%(contents:body)', tag)
      : '',
    commits: lines(git('log', '--no-merges', '--max-count=20', '--format=%s', ...range)),
  });
}

switch (command) {
  case 'version': {
    const { channel, versionName, versionCode } = version();
    const output = `channel=${channel}\nversion-name=${versionName}\nversion-code=${versionCode}\n`;
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, output);
    process.stdout.write(output);
    break;
  }
  case 'notes':
    console.log(notes());
    break;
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
