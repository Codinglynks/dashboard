import { removeBetween } from '@panel/shared';

/** Notes d'une release GitHub (Markdown) ramenées aux blocs des patch notes d'EDP : titres, listes, paragraphes. */
export type NoteBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] };

/** Texte brut : ni lien (le dépôt est privé), ni image, ni mise en forme, ni auteur ajouté par GitHub. */
function plainText(markdown: string): string {
  const text = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/ by @\S+ in https?:\/\/\S+/g, '')
    .replace(/\*\*|__|`/g, '');
  return removeBetween(text, '<', '>').trim();
}

export function parseNotes(markdown: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  let paragraphOpen = false;
  for (const line of removeBetween(markdown, '<!--', '-->').split(/\r?\n/)) {
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    const text = plainText(heading?.[1] ?? item?.[1] ?? line);
    const last = blocks.at(-1);
    // Lien de comparaison et séparateurs : sans intérêt pour l'utilisateur.
    if (!text || /^(Full Changelog\s*:|[-*_]{3,}$)/i.test(text)) {
      paragraphOpen = false;
    } else if (heading) {
      blocks.push({ type: 'heading', text: text === "What's Changed" ? 'Nouveautés' : text });
      paragraphOpen = false;
    } else if (item) {
      if (last?.type === 'list') last.items.push(text);
      else blocks.push({ type: 'list', items: [text] });
      paragraphOpen = false;
    } else if (paragraphOpen && last?.type === 'paragraph') {
      last.text += ` ${text}`;
    } else {
      blocks.push({ type: 'paragraph', text });
      paragraphOpen = true;
    }
  }
  return blocks;
}
