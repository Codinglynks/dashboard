#!/usr/bin/env node
/**
 * Régénère src/lib/common-passwords.ts : mots de passe trop courants, refusés à la création.
 *
 *   node apps/api/scripts/common-passwords.mjs 10k-most-common.txt
 *
 * Liste : « 10k-most-common.txt » de SecLists (licence MIT, github.com/danielmiessler/SecLists), plus les mots de
 * passe français ci-dessous. Seul le début de l'empreinte SHA-256 de chaque mot est gardé : la liste contient des
 * mots grossiers.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FRENCH = `motdepasse motdepasse1 azerty azertyuiop azertyui qsdfghjk qsdfghjklm wxcvbn azerty123 bonjour bonsoir coucou
soleil doudou loulou chouchou chocolat chocolate marseille marseille13 paris paris75 lyon toulouse bordeaux nicolas
camille julien thomas maxime alexandre alexis antoine baptiste benjamin guillaume mathieu quentin romain sebastien
charlotte juliette manon marine marion mathilde pauline princesse jetaime jetaimemonamour jtmbb monamour amour
bisous bebe papillon licorne football foot rugby basket equipe psg olympique ecole college lycee ecoledirecte pronote
eleve parent professeur panel admin administrateur invite secret securite connexion bienvenue vacances ordinateur
internet famille maison voiture musique naruto pokemon minecraft fortnite`;

const words = readFileSync(process.argv[2], 'utf8').split('\n').concat(FRENCH.split(/\s+/));
const known = [...new Set(words.map((w) => w.trim().toLowerCase()))].filter((w) => w.length >= 4);
const prefixes = known.map((w) => createHash('sha256').update(w).digest().subarray(0, 4));
prefixes.sort(Buffer.compare);

writeFileSync(
  new URL('../src/lib/common-passwords.ts', import.meta.url),
  `/** Généré par scripts/common-passwords.mjs : débuts (4 octets) d'empreintes SHA-256, en base64. */
export const COMMON_PASSWORDS =
  '${Buffer.concat(prefixes).toString('base64')}';
`,
);
console.info(`${known.length} mots de passe`);
