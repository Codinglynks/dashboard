#!/usr/bin/env bash
# Publie docs/wiki/ dans le wiki GitHub du dépôt (dépôt git séparé). Les liens entre pages perdent leur « .md » et
# les liens vers le code deviennent absolus. Les pages du wiki absentes de docs/wiki/ ne sont pas touchées.
# Usage : bash scripts/publish-wiki.sh [URL du wiki]
set -euo pipefail

REPO=https://github.com/Codinglynks/dashboard
WIKI=${1:-$REPO.wiki.git}
SRC=$(cd "$(dirname "$0")/../docs/wiki" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

git clone --quiet "$WIKI" "$TMP/wiki"
for page in "$SRC"/*.md; do
  sed -E \
    -e "s#\]\(\.\./\.\./#](${REPO}/blob/main/#g" \
    -e "s#\]\(\.\./#](${REPO}/blob/main/docs/#g" \
    -e 's#\]\(([A-Za-z_-]+)\.md(\#[^)]*)?\)#](\1\2)#g' \
    "$page" > "$TMP/wiki/$(basename "$page")"
done

cd "$TMP/wiki"
git add -A
if git diff --cached --quiet; then
  echo 'Wiki déjà à jour.'
  exit 0
fi
git diff --cached --stat
git commit --quiet -m 'Met à jour le wiki depuis docs/wiki'
git push --quiet origin HEAD
echo 'Wiki publié.'
