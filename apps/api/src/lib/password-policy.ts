import { COMMON_PASSWORDS } from './common-passwords';
import { b64ToBytes, sha256Hex } from './crypto';
import { badRequest } from './http';

let known: Set<string> | undefined;

function knownPrefixes(): Set<string> {
  if (known) return known;
  known = new Set();
  const bytes = b64ToBytes(COMMON_PASSWORDS);
  for (let i = 0; i < bytes.length; i += 4) {
    known.add([...bytes.subarray(i, i + 4)].map((b) => b.toString(16).padStart(2, '0')).join(''));
  }
  return known;
}

const isKnown = async (word: string) => knownPrefixes().has((await sha256Hex(word)).slice(0, 8));

/** Au-delà, un mot courant suivi de chiffres ou de symboles est accepté. */
const LONG_ENOUGH = 12;

/** « aaaaaaaa », « 12345678 », « 87654321 » : chaque caractère se déduit du précédent. */
function isSequence(password: string): boolean {
  const steps = [...password].slice(1).map((ch, i) => ch.charCodeAt(0) - password.charCodeAt(i));
  return steps.every((s) => s === steps[0] && Math.abs(s) <= 1);
}

/** Refuse les mots de passe essayés en premier par un attaquant : courants, suites, nom d'utilisateur. */
export async function assertPasswordAllowed(password: string, username?: string): Promise<void> {
  const lower = password.toLowerCase();
  const base = lower.replace(/[^a-z]+$/, '');
  if (
    isSequence(lower) ||
    (await isKnown(lower)) ||
    (lower.length < LONG_ENOUGH && (base === username || (await isKnown(base)))) ||
    lower === username
  ) {
    throw badRequest(
      'Ce mot de passe est trop courant ou trop facile à deviner : choisissez-en un autre.',
      'weak_password',
    );
  }
}
