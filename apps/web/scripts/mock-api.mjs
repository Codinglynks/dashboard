#!/usr/bin/env node
/**
 * API factice pour développer et vérifier le frontend sans Cloudflare, Google ni École Directe.
 *
 *   node apps/web/scripts/mock-api.mjs            # écoute sur http://localhost:8787
 *   MOCK_PORT=9000 MOCK_LOGGED_IN=0 node …        # port, session initiale (1 = connecté en admin)
 *   MOCK_GOOGLE=0 MOCK_ED=0 MOCK_ED_SERVER=0      # désactive Google, École Directe, le relais ÉD
 *   MOCK_GMAIL_READONLY=1                          # Gmail sans les autorisations « envoi » et « modification »
 *   MOCK_ED_CONTACTS=0                             # aucun destinataire École Directe ; error : liste en erreur
 *   MOCK_USER=u-new                                # utilisateur connecté d'office (voir ci-dessous)
 *   MOCK_ANNOUNCEMENTS=0                           # aucune annonce (sinon une de chaque niveau, non lues)
 *   MOCK_RELEASE=1                                 # une release GitHub non lue (patch notes à l'ouverture)
 *   MOCK_PRONOTE=0                                 # Pronote désactivé (DISABLE_PRONOTE) ; MOCK_PRONOTE_LINKED=1 :
 *                                                  # Pronote rattaché à `demo` (avec MOCK_ED=0 : source affichée)
 *   MOCK_TIMETABLE=unavailable                     # créneaux libres : emploi du temps en panne (aussi partial, outdated, reauth)
 *   MOCK_PRONOTE_REAUTH=1                          # session Pronote expirée (feuille de reconnexion)
 *   MOCK_PRONOTE_KIND=parent                       # compte Pronote rattaché en profil Parent
 *
 *   MOCK_REVISION=google                           # plan de révision : Google Agenda en panne ;
 *                                                  # loading : la réponse ne vient pas
 *   MOCK_FCM=0                                     # Notifications de l'application Android non configurées
 *   MOCK_PUSH=fail                                 # Notifications : l'essai échoue (service push injoignable)
 *   MOCK_AI=1                                      # IA déjà reliée ; invalid_key, quota ou error : dans cet état
 *   MOCK_ADMIN_TOTP=0                              # admin sans double authentification (écran d'ajout imposé) ;
 *                                                  # avec MOCK_ADMIN_PASSWORD=0 : sans mot de passe non plus
 *   MOCK_TURNSTILE=1x00000000000000000000BB        # clé de test Turnstile (2x… : refuse toujours)
 *   MOCK_REAUTH=1                                  # connexion ancienne : mot de passe redemandé avant de toucher
 *                                                  # aux méthodes de connexion (« faux » est refusé)
 *
 * Vite (`pnpm --filter @panel/web dev`) relaie /api vers ce serveur (même origine pour le navigateur).
 * Toutes les données sont inventées. Identifiants de démonstration :
 *   - compte Panel : `demo` / n'importe quel mot de passe ; `totp` / … demande le code 123456 ;
 *   - panel Admin (verrouillé au départ) : code 123456 ;
 *   - École Directe : `eleve` / … ; `qcm` / … pose le QCM (bonne réponse : « Mars »).
 *   - Pronote : toute adresse https, identifiant `eleve` / … ; `faux` refuse les identifiants, `pin`
 *     demande une double authentification (non prise en charge). Mêmes données qu'École Directe.
 *   - IA : toute clé de 10 caractères ou plus ; une clé contenant « refus » est refusée.
 * Trois profils pour l'assistant de première connexion (état propre à chaque utilisateur) :
 *   - existant : `u-admin` (`demo`) : tout est lié, l'assistant n'est jamais proposé (`idle`) ;
 *   - neuf : `u-new` (identifiant `nouveau`) : rien n'est lié, assistant en cours (`pending`) ;
 *   - invité : `u-invite`, créé par `/invite/invitation-demo` : rien n'est lié, assistant en cours
 *     (créé avec École Directe : compte École Directe déjà rattaché).
 */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.MOCK_PORT ?? 8787);
const flag = (name, def = '1') => (process.env[name] ?? def) !== '0';
const GOOGLE = flag('MOCK_GOOGLE');
const GMAIL_WRITE = GOOGLE && !flag('MOCK_GMAIL_READONLY', '0');
const ED = flag('MOCK_ED');
const ED_SERVER = flag('MOCK_ED_SERVER');
const PRONOTE = flag('MOCK_PRONOTE');
const PRONOTE_LINKED = flag('MOCK_PRONOTE_LINKED', '0');
const PRONOTE_REAUTH = flag('MOCK_PRONOTE_REAUTH', '0');
const PRONOTE_KIND = process.env.MOCK_PRONOTE_KIND === 'parent' ? 'parent' : 'student';
const TIMETABLE = process.env.MOCK_TIMETABLE;
const TZ = 'Europe/Paris';

// --- Dates ---------------------------------------------------------------------------------------

const DAY = 86400_000;
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
today.setHours(0, 0, 0, 0);
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const at = (d, h, m = 0) => {
  const x = new Date(d);
  x.setHours(h, m, 0, 0);
  return x;
};
const edDateTime = (d) => `${isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Prochain jour ouvré (lundi-vendredi) à partir de `d` + n jours. */
function schoolDay(n) {
  let d = addDays(today, n);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
  return d;
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

// --- État ----------------------------------------------------------------------------------------

const users = [
  {
    id: 'u-admin',
    displayName: 'Alex Martin',
    role: 'admin',
    active: true,
    createdAt: '2026-09-01T08:00:00Z',
  },
  {
    id: 'u-sam',
    displayName: 'Sam Bernard',
    role: 'user',
    active: true,
    createdAt: '2026-09-12T18:30:00Z',
  },
  {
    id: 'u-new',
    displayName: 'Nina Nouvelle',
    role: 'user',
    active: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'u-old',
    displayName: 'Ancien compte',
    role: 'user',
    active: false,
    createdAt: '2026-09-20T10:00:00Z',
  },
];
const identities = {
  'u-admin': [
    { id: 'i-pw', provider: 'password', label: 'demo', createdAt: '2026-09-01T08:00:00Z' },
    ...(GOOGLE
      ? [
          {
            id: 'i-g',
            provider: 'google',
            label: 'alex.martin@example.com',
            createdAt: '2026-09-02T08:00:00Z',
          },
        ]
      : []),
    ...(ED
      ? [
          {
            id: 'i-ed',
            provider: 'ecoledirecte',
            label: 'Alex Martin',
            createdAt: '2026-09-03T08:00:00Z',
          },
        ]
      : []),
  ],
  'u-sam': [{ id: 'i-sam', provider: 'password', label: 'sam', createdAt: '2026-09-12T18:30:00Z' }],
  'u-new': [
    { id: 'i-new', provider: 'password', label: 'nouveau', createdAt: new Date().toISOString() },
  ],
  'u-old': [],
};
const sessions = new Map();
if (flag('MOCK_LOGGED_IN')) sessions.set('mock-session', process.env.MOCK_USER ?? 'u-admin');
const challenges = new Map();

// --- État propre à chaque utilisateur (liaisons, TOTP, assistant de première connexion) ----------------
/** Même valeur que `PRIVACY_POLICY_VERSION` (packages/shared/src/privacy.ts). */
const PRIVACY_POLICY_VERSION = '2026-12-31.1';

const IDLE_ONBOARDING = {
  status: 'idle',
  step: null,
  skipped: [],
  startedAt: null,
  completedAt: null,
};
const freshOnboarding = () => ({
  status: 'pending',
  step: null,
  skipped: [],
  startedAt: new Date().toISOString(),
  completedAt: null,
});
/** Même logique que `reduceOnboarding` (packages/shared/src/onboarding.ts) : le mock ne lit pas le TypeScript. */
function reduceOnboarding(state, action) {
  const now = new Date().toISOString();
  const order = ['welcome', 'ed', 'google', 'preferences', 'security', 'tour', 'done'];
  const sorted = (steps) => order.filter((x) => steps.includes(x));
  if (action.type === 'restart') return freshOnboarding();
  if (state.status !== 'pending') return state;
  switch (action.type) {
    case 'goto':
      return { ...state, step: action.step };
    case 'advance':
      return {
        ...state,
        step: action.to,
        skipped: sorted(state.skipped.filter((x) => x !== action.from)),
      };
    case 'skip':
      return { ...state, step: action.to, skipped: sorted([...state.skipped, action.from]) };
    case 'complete':
      return { ...state, status: 'completed', step: 'done', completedAt: now };
    case 'dismiss':
      return { ...state, status: 'dismissed', completedAt: now };
    default:
      return state;
  }
}
const newUserState = (over = {}) => ({
  ed: { linked: false, selectedStudentId: 1201, needsReauth: false },
  pronote: { linked: false, selectedStudentId: 1201, needsReauth: false },
  google: { linked: false, calendar: false, gmail: false, gmail_send: false, gmail_modify: false },
  totp: false,
  totpLogin: true,
  hasPassword: true,
  adminUnlockedUntil: 0,
  adminUnlockedByDevice: false,
  trustedDevices: [],
  onboarding: { ...IDLE_ONBOARDING },
  homePage: 'dashboard',
  goalMaxGrade: 18,
  privacyAccepted: true,
  ...over,
});
const userStates = {
  'u-admin': newUserState({
    totp: flag('MOCK_ADMIN_TOTP'),
    // Demande à la connexion désactivée : `demo` se connecte directement (`totp` montre la demande).
    totpLogin: false,
    hasPassword: flag('MOCK_ADMIN_PASSWORD'),
    ed: { linked: ED, selectedStudentId: 1201, needsReauth: false },
    pronote: {
      linked: PRONOTE && PRONOTE_LINKED,
      selectedStudentId: 1201,
      needsReauth: PRONOTE_REAUTH,
      kind: PRONOTE_KIND,
    },
    google: {
      linked: GOOGLE,
      calendar: GOOGLE,
      gmail: GOOGLE,
      gmail_send: GMAIL_WRITE,
      gmail_modify: GMAIL_WRITE,
    },
  }),
  'u-sam': newUserState(),
  'u-new': newUserState({ onboarding: freshOnboarding() }),
  'u-old': newUserState({ privacyAccepted: false }),
};
let current = userStates['u-admin'];

const students = [
  { id: 1201, name: 'Camille Martin', className: '1ère G3' },
  { id: 1202, name: 'Léo Martin', className: '4ème B' },
];
/** École Directe de l'utilisateur de la requête en cours (les données ED restent communes aux profils). */
const edState = new Proxy(
  {},
  {
    get: (_, key) => current.ed[key],
    set: (_, key, value) => ((current.ed[key] = value), true),
  },
);

let settings = {
  timezone: TZ,
  dayStart: '08:00',
  dayEnd: '22:00',
  breaks: [],
  lunchEnabled: true,
  lunchStart: '12:00',
  lunchEnd: '13:30',
  excludedDays: [0],
  minSlotMinutes: 30,
  travelMinutes: 30,
};

// --- Données École Directe ---------------------------------------------------------------------

const SUBJECTS = [
  { code: 'MATHS', name: 'MATHEMATIQUES', prof: 'M. Robert', color: '#7e88e8' },
  { code: 'FRANC', name: 'FRANCAIS', prof: 'Mme Petit', color: '#e88ca4' },
  { code: 'AGL1', name: 'ANGLAIS LV1', prof: 'Mme Garnier', color: '#7fd1b9' },
  { code: 'HI-GE', name: 'HISTOIRE-GEOGRAPHIE', prof: 'M. Lefèvre', color: '#f0b36a' },
  { code: 'PH-CH', name: 'PHYSIQUE-CHIMIE', prof: 'Mme Moreau', color: '#a68ce8' },
  { code: 'SVT', name: 'SCIENCES VIE & TERRE', prof: 'M. Fontaine', color: '#8ed36d' },
  { code: 'EPS', name: 'ED.PHYSIQUE & SPORT.', prof: 'M. Chevalier', color: '#6cc4e8' },
];

function competencyNotes(periods) {
  const skill = (id, libelleCompetence, valeur) => ({
    idElemProg: id,
    idCompetence: id,
    libelleCompetence,
    descriptif: '',
    valeur,
    cdt: '',
  });
  const evals = [
    {
      id: 5100,
      code: 'FRANC',
      devoir: 'Compétences — expression orale',
      date: '2026-11-27',
      skills: [
        skill(1, 'Communiquer à l’oral', '4'),
        skill(2, 'Argumenter', '3'),
        skill(3, 'Lire un texte', '2'),
        skill(4, 'Rédiger une synthèse', '1'),
        skill(5, 'Participer au débat', ''),
      ],
    },
    {
      id: 5101,
      code: 'MATHS',
      devoir: 'Compétences — raisonnement',
      date: '2026-11-10',
      skills: [skill(6, 'Chercher', '3'), skill(7, 'Modéliser', '0')],
    },
    {
      id: 5103,
      code: 'MATHS',
      devoir: 'Compétences — calcul mental',
      date: '2026-11-12',
      skills: [skill(10, 'Calculer', '4')],
    },
    {
      id: 5102,
      code: 'SVT',
      devoir: 'Contrôle — cellule, avec compétences',
      date: '2026-11-18',
      value: '14',
      skills: [skill(8, 'Schématiser', '4'), skill(9, 'Raisonner', '2')],
    },
  ];
  return evals.map((e) => {
    const s = SUBJECTS.find((x) => x.code === e.code);
    const period = periods.find((p) => e.date >= p.start && e.date <= p.end) ?? periods[0];
    return {
      id: e.id,
      devoir: e.devoir,
      codePeriode: period.code,
      codeMatiere: e.code,
      codeSousMatiere: '',
      libelleMatiere: s.name,
      typeDevoir: 'COMPETENCES',
      enLettre: false,
      commentaire: '',
      uncSujet: '',
      uncCorrige: '',
      coef: '1',
      noteSur: '20',
      valeur: e.value ?? '',
      nonSignificatif: false,
      date: e.date,
      dateSaisie: e.date,
      valeurisee: false,
      moyenneClasse: '',
      minClasse: '',
      maxClasse: '',
      elementsProgramme: e.skills,
    };
  });
}

function grades() {
  const periods = [
    { code: 'A001', name: '1er Trimestre', start: '2026-09-01', end: '2026-11-30' },
    { code: 'A002', name: '2ème Trimestre', start: '2026-12-01', end: '2027-03-06' },
    { code: 'A003', name: '3ème Trimestre', start: '2027-03-07', end: '2027-07-04' },
  ];
  const disciplines = SUBJECTS.map((s, i) => ({
    id: i + 1,
    codeMatiere: s.code,
    codeSousMatiere: '',
    discipline: s.name,
    groupeMatiere: false,
    sousMatiere: false,
    coef: s.code === 'MATHS' ? 3 : s.code === 'EPS' ? 1 : 2,
    effectif: '31',
    rang: '',
    moyenneClasse: '',
    moyenneMin: '',
    moyenneMax: '',
    professeurs: [{ id: 100 + i, nom: s.prof }],
    appreciations: [],
  }));
  const rows = [
    ['MATHS', 'Contrôle — fonctions affines', '2026-09-18', '15,5', '20', '2', '11,8', '4', '19'],
    ['MATHS', 'Interrogation — suites', '2026-10-09', '17', '20', '1', '12,4', '6', '20'],
    ['MATHS', 'DS — second degré', '2026-11-13', '13', '20', '3', '10,9', '3', '18'],
    ['FRANC', 'Commentaire de texte', '2026-09-25', '12', '20', '2', '11,2', '5', '17'],
    ['FRANC', 'Lecture cursive', '2026-10-16', '14', '20', '1', '12,9', '8', '18'],
    ['FRANC', 'Dissertation', '2026-11-20', '11,5', '20', '3', '10,6', '4', '16,5'],
    ['AGL1', 'Compréhension orale', '2026-09-30', '16', '20', '1', '13,1', '7', '19'],
    ['AGL1', 'Expression écrite', '2026-11-06', '18', '20', '2', '12,7', '6', '19,5'],
    ['HI-GE', 'Croquis — la France', '2026-10-02', '14,5', '20', '1', '12', '6', '18'],
    ['HI-GE', 'Composition', '2026-11-17', '13', '20', '2', '11,4', '5', '17'],
    ['PH-CH', 'TP — dosage', '2026-10-07', '16,5', '20', '1', '13,6', '8', '19'],
    ['PH-CH', 'DS — mouvement', '2026-11-24', '9,5', '20', '2', '10,2', '3', '17,5'],
    ['SVT', 'Exposé — génétique', '2026-10-14', '17,5', '20', '1', '14,2', '10', '19'],
    ['SVT', 'Contrôle — cellule', '2026-11-26', 'Abs', '20', '2', '11,5', '4', '18'],
    ['EPS', 'Course d’orientation', '2026-10-21', '15', '20', '1', '14', '9', '18'],
    ['MATHS', 'Interrogation — dérivation', '2026-12-04', '18', '20', '1', '12,1', '5', '20'],
    ['FRANC', 'Oral — poésie', '2026-12-08', '15', '20', '1', '13', '8', '18'],
  ];
  const notes = rows.map(([code, devoir, date, valeur, noteSur, coef, moy, min, max], i) => {
    const s = SUBJECTS.find((x) => x.code === code);
    const period = periods.find((p) => date >= p.start && date <= p.end) ?? periods[0];
    return {
      id: 5000 + i,
      devoir,
      codePeriode: period.code,
      codeMatiere: code,
      codeSousMatiere: '',
      libelleMatiere: s.name,
      typeDevoir: devoir.split(' ')[0].toUpperCase(),
      enLettre: false,
      commentaire: '',
      uncSujet: '',
      uncCorrige: '',
      coef,
      noteSur,
      valeur,
      nonSignificatif: false,
      date,
      dateSaisie: date,
      valeurisee: false,
      moyenneClasse: moy,
      minClasse: min,
      maxClasse: max,
      elementsProgramme: [],
    };
  });
  // Évaluations de compétences, au format École Directe : valeur vide, niveaux 1 à 4 (0 ou vide = non évaluée).
  notes.push(...competencyNotes(periods));
  return {
    periodes: periods.map((p) => ({
      idPeriode: p.code,
      codePeriode: p.code,
      periode: p.name,
      annuel: false,
      dateDebut: p.start,
      dateFin: p.end,
      examenBlanc: false,
      cloture: p.end < isoDate(today),
      ensembleMatieres: {
        dateCalcul: '',
        moyenneGenerale: '',
        moyenneClasse: '',
        moyenneMin: '',
        moyenneMax: '',
        nomPP: 'M. Robert',
        appreciationPP: '',
        disciplines,
      },
    })),
    notes,
    parametrage: {
      moyenneClasse: true,
      moyenneMin: true,
      moyenneMax: true,
      coefficientNote: true,
      moyenneCoefMatiere: true,
      moyenneGenerale: true,
      moyenneRang: false,
    },
  };
}

const homework = [
  {
    day: 1,
    code: 'MATHS',
    id: 9101,
    done: false,
    test: false,
    text: '<p>Exercices 34 à 38 page 112 (dérivation).</p>',
  },
  {
    day: 1,
    code: 'AGL1',
    id: 9102,
    done: true,
    test: false,
    text: '<p>Apprendre le vocabulaire de l’unité 4.</p>',
  },
  {
    day: 2,
    code: 'PH-CH',
    id: 9103,
    done: false,
    test: true,
    text: '<p>Contrôle sur le chapitre « Mouvement et interactions ».</p>',
  },
  {
    day: 3,
    code: 'FRANC',
    id: 9104,
    done: false,
    test: false,
    text: '<p>Lire l’acte II de <em>On ne badine pas avec l’amour</em>.</p>',
  },
  {
    day: 4,
    code: 'HI-GE',
    id: 9105,
    done: false,
    test: true,
    text: '<p>Évaluation : la Révolution française, repères et notions.</p>',
  },
  {
    day: 6,
    code: 'SVT',
    id: 9106,
    done: false,
    test: false,
    text: '<p>Compte rendu du TP sur la mitose (1 page).</p>',
  },
  // Assez loin pour un plan de révision complet (J-7, J-3, J-1).
  {
    day: 9,
    code: 'MATHS',
    id: 9107,
    done: false,
    test: true,
    text: '<p>Contrôle sur la dérivation : nombre dérivé, tangente et variations.</p>',
  },
];
/** Pronote : évaluation annoncée dans l'emploi du temps, sans devoir (identifiant de l'API, au-delà de 2^32). */
const pronoteEvaluations = [
  {
    day: 7,
    code: 'AGL1',
    id: 2 ** 32 + 9108,
    done: false,
    test: true,
    text: '<p>Évaluation de 10:00 à 11:00, salle A104.</p>',
    alone: true,
  },
];
const homeworkOf = (pronote) => (pronote ? [...homework, ...pronoteEvaluations] : homework);
const hwDate = (h) => isoDate(schoolDay(h.day));
const hwSubject = (code) => SUBJECTS.find((s) => s.code === code);

function homeworkList(pronote) {
  const out = {};
  for (const h of homeworkOf(pronote)) {
    const s = hwSubject(h.code);
    (out[hwDate(h)] ??= []).push({
      matiere: s.name,
      codeMatiere: s.code,
      aFaire: true,
      idDevoir: h.id,
      donneLe: h.alone ? '' : isoDate(addDays(today, -2)),
      effectue: h.done,
      interrogation: h.test,
      rendreEnLigne: false,
    });
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function homeworkDay(date, pronote) {
  const items = homeworkOf(pronote).filter((h) => hwDate(h) === date);
  const matieres = items.map((h) => {
    const s = hwSubject(h.code);
    return {
      id: h.id,
      matiere: s.name,
      codeMatiere: s.code,
      nomProf: s.prof,
      interrogation: h.test,
      aFaire: {
        idDevoir: h.id,
        contenu: b64(h.text),
        rendreEnLigne: false,
        donneLe: h.alone ? '' : isoDate(addDays(today, -2)),
        effectue: h.done,
        documents:
          h.code === 'MATHS'
            ? [
                {
                  id: 77001,
                  libelle: 'fiche-derivation.pdf',
                  date: isoDate(today),
                  taille: 48211,
                  type: 'FICHIER_CDT',
                },
              ]
            : [],
        contenuDeSeance: {
          contenu: h.alone ? '' : b64('<p>Correction de l’exercice 12, rappel du cours.</p>'),
          documents: [],
        },
      },
    };
  });
  // Contenu de séance seul, sans devoir.
  if (date === isoDate(schoolDay(0))) {
    matieres.push({
      id: 9200,
      matiere: 'SCIENCES VIE & TERRE',
      codeMatiere: 'SVT',
      nomProf: 'M. Fontaine',
      interrogation: false,
      contenuDeSeance: {
        idDevoir: 9200,
        contenu: b64('<p>Observation de cellules au microscope.</p>'),
        documents: [],
      },
    });
  }
  return { date, matieres };
}

function courses(start, end) {
  const out = [];
  const plan = [
    ['MATHS', 8, 0, 9, 0, 'B12'],
    ['FRANC', 9, 0, 10, 0, 'A04'],
    ['AGL1', 10, 15, 11, 15, 'C21'],
    ['HI-GE', 11, 15, 12, 15, 'A11'],
    ['PH-CH', 13, 30, 15, 30, 'LABO 2'],
    ['SVT', 15, 45, 16, 45, 'LABO 1'],
  ];
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    plan.forEach(([code, h1, m1, h2, m2, room], i) => {
      if ((wd === 3 && h1 >= 12) || (wd === 5 && i === 5)) return;
      const s = SUBJECTS.find((x) => x.code === (wd === 2 && i === 5 ? 'EPS' : code));
      const permanence = wd === 2 && i === 2;
      out.push({
        id: Number(`${d.getDate()}${i}`),
        text: permanence ? 'PERMANENCE' : s.name,
        matiere: permanence ? 'PERMANENCE' : s.name,
        codeMatiere: permanence ? 'PERM' : s.code,
        typeCours: permanence ? 'PERMANENCE' : 'COURS',
        start_date: edDateTime(at(d, h1, m1)),
        end_date: edDateTime(at(d, h2, m2)),
        color: s.color,
        dispensable: false,
        dispense: 0,
        prof: s.prof,
        salle: room,
        classe: '1ère G3',
        groupe: '',
        isFlexible: false,
        isModifie: wd === 4 && i === 1,
        isAnnule: wd === 1 && i === 3,
        contenuDeSeance: i === 0,
        devoirAFaire: false,
      });
    });
  }
  return out;
}

const edMessages = [
  {
    id: 801,
    subject: 'Sortie au musée des sciences',
    from: 'M. Fontaine',
    role: 'P',
    days: 1,
    read: false,
    folder: 0,
    body: '<p>Bonjour,</p><p>La sortie au musée aura lieu <strong>jeudi prochain</strong>. Merci de rendre l’autorisation signée.</p><p>Cordialement,<br>M. Fontaine</p>',
    files: [{ id: 66001, libelle: 'autorisation-sortie.pdf', type: 'PIECE_JOINTE' }],
  },
  {
    id: 802,
    subject: 'Conseil de classe du 1er trimestre',
    from: 'Vie scolaire',
    role: 'A',
    days: 3,
    read: true,
    folder: 0,
    body: '<p>Le conseil de classe se tiendra le 10 décembre à 17h30.</p>',
    files: [],
  },
  {
    id: 803,
    subject: 'Correction du DS de mathématiques',
    from: 'M. Robert',
    role: 'P',
    days: 5,
    read: true,
    folder: 7,
    body: '<p>La correction est disponible dans le cahier de texte.</p><script>alert(1)</script>',
    files: [],
  },
  {
    id: 804,
    subject: 'Réunion parents-professeurs',
    from: 'Direction',
    role: 'A',
    days: 9,
    read: true,
    folder: -2,
    body: '<p>Inscriptions ouvertes jusqu’au 5 décembre.</p>',
    files: [],
  },
];
const edSent = [
  {
    id: 850,
    subject: 'Absence de vendredi',
    to: 'Vie scolaire',
    days: 2,
    body: '<p>Bonjour, Camille sera absente vendredi matin (rendez-vous médical).</p>',
  },
];
const edRecipients = [
  { type: 'P', id: 1, name: 'M. Fontaine', detail: 'Physique-chimie' },
  { type: 'P', id: 2, name: 'Mme Bernard', detail: 'Mathématiques' },
  {
    type: 'P',
    id: 3,
    name: 'M. Lefèvre',
    detail: 'Histoire-géographie, Enseignement moral et civique',
  },
  { type: 'P', id: 4, name: 'Mme Garcia', detail: 'Espagnol' },
  { type: 'P', id: 5, name: 'M. Petit', detail: 'Éducation physique et sportive' },
  { type: 'P', id: 6, name: 'Mme Dubois', detail: 'Français' },
  { type: 'A', id: 1, name: 'Vie scolaire', detail: null },
  { type: 'A', id: 2, name: 'Mme Roux', detail: 'Secrétariat' },
];
const edFolders = [{ id: 7, libelle: 'Mathématiques' }];

function messageSummary(m) {
  const date = addDays(today, -m.days);
  return {
    id: m.id,
    mtype: 'received',
    read: m.read,
    idDossier: 0,
    idClasseur: m.folder > 0 ? m.folder : 0,
    transferred: false,
    answered: false,
    brouillon: false,
    canAnswer: true,
    subject: m.subject,
    date: `${isoDate(date)} 09:${pad(10 + m.days)}:00`,
    from: {
      id: 1,
      name: m.from,
      nom: m.from,
      prenom: '',
      civilite: '',
      particule: '',
      role: m.role,
    },
    to: [],
    files: m.files,
  };
}

// --- Données panel -------------------------------------------------------------------------------

const nowIso = () => new Date().toISOString();
let tasks = [
  {
    id: 't1',
    title: 'Préparer l’exposé d’histoire',
    description: 'Diaporama de 10 diapositives',
    estimatedMinutes: 90,
    priority: 'high',
    dueAt: at(schoolDay(4), 8).toISOString(),
    status: 'todo',
    source: 'manual',
    sourceUrl: null,
    scheduledStart: null,
    scheduledEnd: null,
    calendarEventId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  },
  {
    id: 't2',
    title: 'Réserver la salle de sport',
    description: null,
    estimatedMinutes: 15,
    priority: 'normal',
    dueAt: null,
    status: 'todo',
    source: 'manual',
    sourceUrl: null,
    scheduledStart: null,
    scheduledEnd: null,
    calendarEventId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  },
  {
    id: 't3',
    title: 'Répondre à Lucie pour le projet',
    description: 'Mail du 25/11',
    estimatedMinutes: 20,
    priority: 'urgent',
    dueAt: at(addDays(today, 1), 18).toISOString(),
    status: 'in_progress',
    source: 'gmail',
    sourceUrl: null,
    scheduledStart: at(addDays(today, 0), 17).toISOString(),
    scheduledEnd: at(addDays(today, 0), 17, 30).toISOString(),
    calendarEventId: 'ev-task-t3',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  },
  {
    id: 't4',
    title: 'Rendre le livre au CDI',
    description: null,
    estimatedMinutes: 10,
    priority: 'low',
    dueAt: null,
    status: 'done',
    source: 'manual',
    sourceUrl: null,
    scheduledStart: null,
    scheduledEnd: null,
    calendarEventId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  },
  // Tâche liée à un contrôle École Directe : affichée dans le cahier de texte juste après ce devoir.
  {
    id: 't5',
    title: 'Réviser le contrôle de physique',
    description: 'Refaire les exercices 12 à 15 et relire la fiche de cours.',
    estimatedMinutes: 60,
    priority: 'high',
    dueAt: at(schoolDay(1), 20).toISOString(),
    status: 'todo',
    source: 'manual',
    sourceUrl: null,
    scheduledStart: null,
    scheduledEnd: null,
    calendarEventId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    linkedRef: '1201:9103',
    linkedDate: hwDate(homework.find((h) => h.id === 9103)),
    linkedSubject: 'PHYSIQUE-CHIMIE',
  },
];

/** Forme complète d'une tâche (champs ajoutés avec les tâches liées et la date de réalisation). */
const TASK_DEFAULTS = {
  sourceRef: null,
  completedAt: null,
  linkedRef: null,
  linkedDate: null,
  linkedSubject: null,
  planId: null,
  calendarState: null,
};
/** Plans de révision ; leurs séances sont des tâches (`planId`). */
let revisionPlans = [];
/** Comme l'API : la dernière séance supprimée emporte le plan. */
const dropEmptyPlans = () =>
  (revisionPlans = revisionPlans.filter((p) => tasks.some((t) => t.planId === p.id)));
tasks = tasks.map((t) => ({
  ...TASK_DEFAULTS,
  ...t,
  completedAt: t.status === 'done' ? nowIso() : null,
}));

/** Cours annulé du lundi, recopié dans Google Agenda jusqu'à sa suppression. */
const removedEvents = new Set();
const isCancelledCourse = (e) => e.id.startsWith('ev-annule-');

function calendarEvents(from, to) {
  const out = [];
  for (let d = new Date(from); d < to; d = addDays(d, 1)) {
    const wd = d.getDay();
    if (wd === 1 && schoolLinked() && !removedEvents.has(`ev-annule-${isoDate(d)}`))
      out.push({
        id: `ev-annule-${isoDate(d)}`,
        title: 'Histoire-Géo',
        start: at(d, 11, 15).toISOString(),
        end: at(d, 12, 15).toISOString(),
        allDay: false,
        location: null,
        htmlLink: null,
        taskId: null,
      });
    // Cours recopié dans Google Agenda : masqué dans l'Agenda quand les cours sont affichés.
    if (wd === 2 && schoolLinked())
      out.push({
        id: `ev-cours-${isoDate(d)}`,
        title: 'Maths',
        start: at(d, 8).toISOString(),
        end: at(d, 9).toISOString(),
        allDay: false,
        location: null,
        htmlLink: null,
        taskId: null,
      });
    if (wd === 3)
      out.push({
        id: `ev-sport-${isoDate(d)}`,
        title: 'Entraînement de basket',
        start: at(d, 14).toISOString(),
        end: at(d, 16).toISOString(),
        allDay: false,
        location: 'Gymnase',
        htmlLink: null,
        taskId: null,
      });
    if (wd === 3)
      out.push({
        id: `ev-dentiste-${isoDate(d)}`,
        title: 'Dentiste',
        start: at(d, 17).toISOString(),
        end: at(d, 17, 45).toISOString(),
        allDay: false,
        location: '12 rue des Lilas, Paris',
        htmlLink: null,
        taskId: null,
      });
    if (wd === 2 || wd === 4)
      out.push({
        id: `ev-piano-${isoDate(d)}`,
        title: 'Cours de piano',
        start: at(d, 18).toISOString(),
        end: at(d, 19).toISOString(),
        allDay: false,
        location: 'Conservatoire',
        htmlLink: null,
        taskId: null,
      });
    if (wd === 6)
      out.push({
        id: `ev-family-${isoDate(d)}`,
        title: 'Déjeuner en famille',
        start: at(d, 12).toISOString(),
        end: at(d, 14, 30).toISOString(),
        allDay: false,
        location: null,
        htmlLink: null,
        taskId: null,
      });
  }
  for (const t of tasks) {
    if (
      t.scheduledStart &&
      t.calendarEventId &&
      new Date(t.scheduledStart) >= from &&
      new Date(t.scheduledStart) < to
    ) {
      out.push({
        id: t.calendarEventId,
        title: t.planId && t.status === 'done' ? `Fait : ${t.title}` : t.title,
        start: t.scheduledStart,
        end: t.scheduledEnd,
        allDay: false,
        location: null,
        htmlLink: t.planId ? 'https://calendar.google.com/calendar/' : null,
        taskId: t.id,
        planId: t.planId,
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** Emploi du temps manquant dans les créneaux libres (MOCK_TIMETABLE, session expirée) ; `null` : rien à signaler. */
function coursesIssue() {
  const school = edState.linked ? 'ecoledirecte' : 'pronote';
  const account = edState.linked ? edState : current.pronote;
  if (!account.linked) return null;
  if (account.needsReauth) return { reason: 'reauth', school };
  if (!TIMETABLE) return null;
  return {
    reason: TIMETABLE,
    school,
    ...(TIMETABLE === 'outdated' && { fetchedAt: addDays(today, -3).toISOString() }),
  };
}
const schoolLinked = () => edState.linked || current.pronote.linked;

/** Trajets (services/travel.ts), en plus simple : sans les cours. */
function travel(from, to) {
  const out = [];
  const duration = settings.travelMinutes * 60_000;
  if (!duration) return out;
  const add = (start, end, a, b) =>
    end > start &&
    out.push({
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      from: a,
      to: b,
    });
  for (let d = new Date(from); d < to; d = addDays(d, 1)) {
    let last = null;
    for (const e of calendarEvents(d, addDays(d, 1)).filter((e) => e.location)) {
      const start = Date.parse(e.start);
      if (last?.location !== e.location)
        add(
          Math.max(start - duration, last ? Date.parse(last.end) : 0),
          start,
          last?.location ?? null,
          e.location,
        );
      last = e;
    }
    if (last) add(Date.parse(last.end), Date.parse(last.end) + duration, last.location, null);
  }
  return out;
}

/** Heures de cours (ni cours annulés, ni permanences), comme services/slots.ts. */
const courseHours = (from, to) =>
  schoolLinked()
    ? courses(from, to)
        .filter((c) => !c.isAnnule && c.typeCours !== 'PERMANENCE')
        .map((c) => ({ ...c, start: new Date(c.start_date), end: new Date(c.end_date) }))
    : [];

/** Séances à faire des plans de révision, sauf celles de `exceptPlanId`. */
const revisionSessions = (exceptPlanId) =>
  tasks.filter((t) => t.planId && t.planId !== exceptPlanId && t.status !== 'done');

/** Même calcul que l'API (services/slots.ts), en plus simple : réglages, moins l'agenda, les cours et les séances. */
function freeSlots(from, to, planId = null) {
  const issue = coursesIssue();
  const time = (d, hhmm) => at(d, ...hhmm.split(':').map(Number)).getTime();
  const own = new Set(tasks.filter((t) => t.planId && t.planId === planId).map((t) => t.id));
  const out = [];
  for (let d = new Date(from); d < to; d = addDays(d, 1)) {
    if (settings.excludedDays.includes(d.getDay())) continue;
    const midnight = at(d, 0);
    const busy = [
      ...settings.breaks,
      ...(settings.lunchEnabled ? [{ start: settings.lunchStart, end: settings.lunchEnd }] : []),
    ].map((b) => [time(d, b.start), time(d, b.end)]);
    if (GOOGLE)
      for (const e of calendarEvents(midnight, addDays(midnight, 1)))
        if (!e.allDay && !isCancelledCourse(e) && !own.has(e.taskId))
          busy.push([Date.parse(e.start), Date.parse(e.end)]);
    for (const t of revisionSessions(planId))
      busy.push([Date.parse(t.scheduledStart), Date.parse(t.scheduledEnd)]);
    if (GOOGLE)
      for (const t of travel(midnight, addDays(midnight, 1)))
        busy.push([Date.parse(t.start), Date.parse(t.end)]);
    if (schoolLinked() && (!issue || ['partial', 'outdated'].includes(issue.reason)))
      for (const c of courseHours(midnight, midnight)) busy.push([+c.start, +c.end]);
    let cursor = Math.max(time(d, settings.dayStart), Date.now());
    const dayEnd = time(d, settings.dayEnd);
    for (const [start, end] of [...busy.sort((a, b) => a[0] - b[0]), [dayEnd, dayEnd]]) {
      const stop = Math.min(start, dayEnd);
      if (stop - cursor >= settings.minSlotMinutes * 60_000)
        out.push({ start: new Date(cursor).toISOString(), end: new Date(stop).toISOString() });
      cursor = Math.max(cursor, end);
    }
  }
  return out;
}
/** Section « créneaux libres » du tableau de bord : Google Calendar ou un compte scolaire suffit. */
const slotsSection = (from, to) =>
  GOOGLE || schoolLinked()
    ? { ok: true, data: { slots: freeSlots(from, to), coursesIssue: coursesIssue() } }
    : { ok: false, error: 'google_not_connected' };

/** Libellés de l'API (services/gmail-sync.ts) : dossiers de Gmail puis libellés de l'utilisateur. */
const mailLabels = [
  { id: 'INBOX', name: 'Boîte de réception', kind: 'inbox' },
  { id: 'SENT', name: 'Envoyés', kind: 'sent' },
  { id: 'ARCHIVE', name: 'Archivés', kind: 'archive' },
  { id: 'TRASH', name: 'Corbeille', kind: 'trash' },
  { id: 'Label_1', name: 'Associations', kind: 'user' },
  { id: 'Label_2', name: 'Lycée/Orientation', kind: 'user' },
  { id: 'Label_3', name: 'Lycée/Travaux de groupe', kind: 'user' },
];
const ME = { fromName: 'Alex Martin', fromAddr: 'alex.martin@example.com' };
const LUCIE = { fromName: 'Lucie Dupré', fromAddr: 'lucie@example.com' };
const mail = (id, threadId, from, subject, daysAgo, labels, html, attachments = []) => ({
  id,
  threadId,
  ...from,
  to: labels.includes('SENT') ? 'Lucie Dupré <lucie@example.com>' : 'alex.martin@example.com',
  subject,
  date: at(addDays(today, -daysAgo), 8 + daysAgo),
  labels,
  html,
  attachments,
});
/** Du plus ancien au plus récent dans chaque conversation. */
const mails = [
  mail(
    'm1a',
    'th1',
    LUCIE,
    'Projet de SVT : on se répartit les parties ?',
    2,
    ['INBOX', 'Label_3'],
    '<p>Salut&nbsp;!</p><p>Je propose que je fasse l’introduction et toi la partie expérience. On en parle demain&nbsp;?</p><p>Lucie</p>',
  ),
  mail(
    'm1b',
    'th1',
    ME,
    'Re: Projet de SVT : on se répartit les parties ?',
    1,
    ['SENT'],
    '<p>Ça me va&nbsp;! Je commence le protocole ce soir et je t’envoie le brouillon.</p>',
  ),
  mail(
    'm1c',
    'th1',
    LUCIE,
    'Re: Projet de SVT : on se répartit les parties ?',
    0,
    ['INBOX', 'UNREAD', 'Label_3'],
    '<p>Super, voici mon plan. Dis-moi ce que tu en penses&nbsp;:</p><ul><li>Introduction et problématique</li><li>Protocole de l’expérience</li><li>Résultats et conclusion</li></ul><blockquote>Je commence le protocole ce soir et je t’envoie le brouillon.</blockquote>',
    [
      { partId: '1', name: 'plan-projet-svt.pdf', size: 84_000 },
      { partId: '2', name: 'photos de l’expérience au microscope.zip', size: 2_400_000 },
    ],
  ),
  mail(
    'm2a',
    'th2',
    { fromName: 'Club de basket', fromAddr: 'contact@basket.example' },
    'Match de samedi : convocation',
    1,
    ['INBOX', 'UNREAD', 'Label_1'],
    '<table width="100%" cellpadding="0"><tr><td><img src="/api/gmail/image?t=bandeau" alt="Club de basket" width="480" height="120"></td></tr><tr><td style="padding: 16px"><h2 style="color: #5b5bae">Convocation</h2><p>Rendez-vous <b>samedi à 13h</b> au gymnase, maillot bleu.</p><p><a href="https://basket.example/match">Voir le plan d’accès</a></p></td></tr></table>',
  ),
  mail(
    'm3a',
    'th3',
    { fromName: 'Bibliothèque municipale', fromAddr: 'biblio@ville.example' },
    'Rappel : retour de vos documents',
    2,
    ['INBOX'],
    '<p>Bonjour,</p><p>Vos documents sont à rendre avant le 3 décembre.</p>',
  ),
  mail(
    'm4a',
    'th4',
    { fromName: 'Conservatoire', fromAddr: 'accueil@conservatoire.example' },
    'Audition de fin de trimestre',
    4,
    ['INBOX', 'Label_1'],
    '<p>L’audition aura lieu le 15 décembre à 18h.</p>',
    [{ partId: '1', name: 'programme.pdf', size: 52_000 }],
  ),
  mail(
    'm5a',
    'th5',
    { fromName: 'Salon de l’étudiant', fromAddr: 'inscription@salon.example' },
    'Votre invitation au salon de l’orientation',
    9,
    ['Label_2'],
    '<p>Votre invitation est confirmée.</p>',
  ),
];
const inMailLabel = (m, label) =>
  label === 'ARCHIVE'
    ? !m.labels.some((l) => l === 'INBOX' || l === 'SENT')
    : m.labels.includes(label);
const isUnread = (m) => m.labels.includes('UNREAD');
/** Les messages de la corbeille n'apparaissent que dans celle-ci. */
const mailThread = (id, label) =>
  mails.filter((m) => m.threadId === id && m.labels.includes('TRASH') === (label === 'TRASH'));
/** Mails à répondre (services/mail-replies.ts, mail-analysis.ts) : règles, puis avis de l'IA une fois reliée. */
const REPLY_RULES = ['m1c', 'm6a'];
const replyVerdicts = {
  m1c: { minutes: 10, dueDate: null },
  m4a: { minutes: 5, dueDate: isoDate(addDays(today, 1)) },
  m6a: { minutes: 2, dueDate: isoDate(addDays(today, 3)) },
};
const replyDismissed = new Set();
/** MOCK_AI=1 : IA déjà reliée ; MOCK_AI=invalid_key, quota ou error : dans cet état. */
let ai = process.env.MOCK_AI
  ? {
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      status: process.env.MOCK_AI === '1' ? 'ok' : process.env.MOCK_AI,
    }
  : null;
let analyzed = Boolean(ai);
function replyOf(id) {
  const last = mailThread(id, 'INBOX').at(-1);
  if (!last || !last.labels.includes('INBOX')) return { reply: null, replyDismissed: false };
  if (replyDismissed.has(last.id)) return { reply: null, replyDismissed: true };
  const verdict = ai && analyzed ? replyVerdicts[last.id] : null;
  if (verdict) return { reply: { source: 'ai', ...verdict }, replyDismissed: false };
  return {
    reply: REPLY_RULES.includes(last.id) ? { source: 'rules', minutes: null, dueDate: null } : null,
    replyDismissed: false,
  };
}
const byReply = (a, b) =>
  (a.reply ? 0 : 1) - (b.reply ? 0 : 1) ||
  (a.reply?.dueDate ?? '9999').localeCompare(b.reply?.dueDate ?? '9999') ||
  b.date.localeCompare(a.date);
const mailsToReply = () =>
  mailThreads('INBOX')
    .filter((t) => t.reply)
    .map((t) => ({ ...mailSummary(mailThread(t.id, 'INBOX').at(-1)), reply: t.reply }));
/** Même regroupement que `toThread` (apps/api/src/services/gmail-sync.ts). */
function mailThreads(label) {
  return [...new Set(mails.map((m) => m.threadId))]
    .map((id) => {
      const all = mailThread(id, label);
      const last = all.findLast((m) => inMailLabel(m, label));
      if (!last) return null;
      const received = all.findLast((m) => !m.labels.includes('SENT')) ?? last;
      return {
        id,
        lastMessageId: last.id,
        author: label === 'SENT' ? last.to.replace(/ <.*/, '') : received.fromName,
        subject: all[0].subject,
        date: last.date.toISOString(),
        unread: all.some(isUnread),
        messageCount: all.length,
        hasAttachments: all.some((m) => m.attachments.length > 0),
        ...(label === 'INBOX' ? replyOf(id) : { reply: null, replyDismissed: false }),
      };
    })
    .filter(Boolean)
    .sort(byReply);
}
const mailbox = (label) => ({
  labels: mailLabels,
  list: {
    label,
    threads: mailThreads(label),
    lastSyncAt: nowIso(),
    lastStatus: 'ok',
    lastError: null,
    analysisPending: label === 'INBOX' && ai?.status === 'ok' && ai.provider !== 'ovh' && !analyzed,
    ...(label === 'INBOX' && ai?.status === 'ok' && ai.provider === 'ovh' && !analyzed
      ? { keylessPending: true }
      : {}),
  },
});
const unreadMails = () =>
  mails.filter((m) => isUnread(m) && m.labels.includes('INBOX') && !m.labels.includes('TRASH'));
const mailSummary = (m) => ({
  id: m.id,
  threadId: m.threadId,
  fromName: m.fromName,
  fromAddr: m.fromAddr,
  subject: m.subject,
  date: m.date.toISOString(),
  unread: isUnread(m),
});
/** Bandeau de démonstration renvoyé par le relais d'images. */
const MAIL_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAeAAAAB4CAIAAACl9LZYAAABZ0lEQVR42u3UMQ0AMAgAQXzioOJYaqwSqoCdhEtOwQ8fmQXAQCEBgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDQABg1g0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQKgAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABq0CgEEDYNAABg2AQQMYNAAGDUAz6HcPAAMZNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0wGIfp6QawwGBiGkAAAAASUVORK5CYII=',
  'base64',
);

const logs = [
  {
    id: 3,
    createdAt: nowIso(),
    level: 'info',
    category: 'auth',
    event: 'login_success',
    userId: 'u-admin',
    userName: 'Alex Martin',
    method: 'password',
    ip: '203.0.113.10',
    detail: null,
  },
  {
    id: 2,
    createdAt: new Date(Date.now() - 3600_000).toISOString(),
    level: 'warn',
    category: 'sync',
    event: 'ed_token_expired',
    userId: 'u-sam',
    userName: 'Sam Bernard',
    method: 'ecoledirecte',
    ip: null,
    detail: null,
  },
  {
    id: 1,
    createdAt: new Date(Date.now() - 7200_000).toISOString(),
    level: 'error',
    category: 'server',
    event: 'unhandled_error',
    userId: null,
    userName: null,
    method: null,
    ip: null,
    detail: { path: '/api/gmail/sync' },
  },
];
let invitations = [
  {
    id: 'inv1',
    kind: 'invite',
    role: 'user',
    note: 'Pour Jordan',
    targetUserName: null,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + 2 * DAY).toISOString(),
  },
];

// Annonces des admins : une de chaque niveau, plus une expirée et une désactivée (visibles dans l'admin).
const LEVEL_RANK = { urgent: 0, important: 1, info: 2 };
const announcement = (id, level, title, message, hoursAgo, over = {}) => ({
  id,
  title,
  message,
  level,
  createdAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
  updatedAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
  expiresAt: null,
  active: true,
  createdBy: 'u-admin',
  ...over,
});
let announcements = flag('MOCK_ANNOUNCEMENTS')
  ? [
      announcement(
        'ann-info',
        'info',
        'Nouvelle page Agenda',
        'L’agenda affiche maintenant vos cours, vos tâches planifiées et vos événements Google sur la même grille.\nVous pouvez choisir les couches affichées depuis la barre d’outils.',
        30,
      ),
      announcement(
        'ann-important',
        'important',
        'Synchronisation École Directe ralentie',
        'École Directe répond lentement cette semaine : vos notes et devoirs peuvent mettre quelques minutes de plus à se mettre à jour.',
        5,
        { expiresAt: new Date(Date.now() + 6 * DAY).toISOString() },
      ),
      announcement(
        'ann-urgent',
        'urgent',
        'Maintenance ce soir à 22 h',
        'Le panel sera indisponible ce soir de 22 h à 23 h pour une mise à jour. Enregistrez vos tâches en cours avant 22 h.',
        1,
        { expiresAt: new Date(Date.now() + DAY).toISOString() },
      ),
      announcement(
        'ann-expired',
        'important',
        'Changement d’horaires du relais',
        'Le relais École Directe redémarre chaque nuit à 4 h.',
        24 * 20,
        { expiresAt: new Date(Date.now() - 2 * DAY).toISOString() },
      ),
      announcement(
        'ann-inactive',
        'info',
        'Brouillon : nouveautés de janvier',
        'Liste des nouveautés à venir.',
        48,
        { active: false },
      ),
    ]
  : [];
/** Lectures : identifiant d'annonce → ensemble des utilisateurs qui l'ont fermée. */
const announcementReads = new Map([['ann-info', new Set(['u-sam'])]]);
const announcementStatus = (a) =>
  !a.active ? 'inactive' : a.expiresAt && a.expiresAt <= nowIso() ? 'expired' : 'active';
const publicAnnouncement = (a) => ({
  id: a.id,
  title: a.title,
  message: a.message,
  level: a.level,
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
  expiresAt: a.expiresAt,
});
const byLevelThenDate = (a, b) =>
  LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.createdAt.localeCompare(a.createdAt);

// --- Serveur -------------------------------------------------------------------------------------

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const err = (res, status, code, message) => send(res, status, { error: { code, message } });

function sessionUser(req) {
  const sid = /(?:^|;\s*)mock_sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  const uid =
    (sid && sessions.get(sid)) ??
    (sessions.has('mock-session') && !req.headers.cookie?.includes('mock_logout=1')
      ? sessions.get('mock-session')
      : undefined);
  return users.find((u) => u.id === uid);
}
function login(res, userId) {
  const sid = randomUUID();
  sessions.set(sid, userId);
  return {
    'Set-Cookie': [
      `mock_sid=${sid}; Path=/; HttpOnly; SameSite=Lax`,
      'mock_logout=; Path=/; Max-Age=0',
    ],
  };
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function edStatus() {
  return {
    linked: edState.linked,
    displayName: edState.linked ? 'Alex Martin' : null,
    students: edState.linked ? students : [],
    selectedStudentId: edState.linked ? edState.selectedStudentId : null,
    needsReauth: edState.needsReauth,
    passwordSaved: Boolean(edState.passwordSaved),
    lastSyncAt: edState.linked ? new Date(Date.now() - 900_000).toISOString() : null,
    lastStatus: edState.linked ? 'ok' : null,
    lastError: null,
  };
}

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

// Authentification
route('GET', '/api/auth/config', () => ({
  googleEnabled: GOOGLE,
  edServerEnabled: ED_SERVER,
  pronoteEnabled: PRONOTE,
  contactEmail: process.env.MOCK_CONTACT_EMAIL || null,
  turnstileSiteKey: process.env.MOCK_TURNSTILE || null,
}));
route('POST', '/api/auth/app-challenge', () => ({ challenge: null }));
route('GET', '/api/auth/csrf', () => ({ csrfToken: 'mock-csrf' }));
let refreshToken = '0';
route('GET', '/api/app/refresh', () => ({ token: refreshToken }));

const needsTotp = (user) => user.role === 'admin' && !userStates[user.id]?.totp;
const unlockSeconds = () =>
  Math.max(0, Math.round((current.adminUnlockedUntil - Date.now()) / 1000));
route('GET', '/api/auth/session', ({ user }) =>
  user
    ? {
        authenticated: true,
        csrfToken: 'mock-csrf',
        user: {
          id: user.id,
          displayName: user.displayName,
          role: user.role,
          onboarding: userStates[user.id]?.onboarding ?? IDLE_ONBOARDING,
          homePage: userStates[user.id]?.homePage ?? 'dashboard',
          goalMaxGrade: userStates[user.id]?.goalMaxGrade ?? 18,
          avatarVersion: null,
          lastLoginAt: new Date(Date.now() - 2 * DAY).toISOString(),
          privacyAccepted: userStates[user.id]?.privacyAccepted ?? true,
          totpSetupRequired: needsTotp(user),
          adminUnlockSeconds: unlockSeconds(),
          adminUnlockedByDevice: unlockSeconds() > 0 && current.adminUnlockedByDevice,
          hasTrustedDevice: user.role === 'admin' && current.trustedDevices.length > 0,
        },
      }
    : { authenticated: false, csrfToken: 'mock-csrf' },
);
route('GET', '/api/auth/bootstrap', () => ({ needsBootstrap: process.env.MOCK_BOOTSTRAP === '1' }));
route('POST', '/api/auth/bootstrap', ({ res }) =>
  send(res, 200, { status: 'ok' }, login(res, 'u-admin')),
);
const adminLoginTotp = () => userStates['u-admin'].totp && userStates['u-admin'].totpLogin;
function totpChallenge() {
  const id = randomUUID();
  challenges.set(id, 'totp');
  return id;
}
route('POST', '/api/auth/login', ({ req, body, res }) => {
  if (process.env.MOCK_TURNSTILE && !req.headers['x-panel-turnstile'])
    return err(
      res,
      403,
      'client_check_failed',
      'La vérification de sécurité n’a pas abouti. Rechargez la page et désactivez votre bloqueur de publicités, puis réessayez.',
    );
  if (!body.username || !body.password) return err(res, 400, 'validation', 'Champs requis');
  if (body.username === 'faux')
    return err(res, 401, 'invalid_credentials', 'Identifiants invalides');
  if (body.username === 'nouveau') return send(res, 200, { status: 'ok' }, login(res, 'u-new'));
  if (body.username === 'sam') return send(res, 200, { status: 'ok' }, login(res, 'u-sam'));
  if (body.username === 'totp' || adminLoginTotp()) {
    return { status: 'totp_required', challengeId: totpChallenge() };
  }
  return send(res, 200, { status: 'ok' }, login(res, 'u-admin'));
});
route('POST', '/api/auth/login/totp', ({ body, res }) => {
  if (challenges.get(body.challengeId) !== 'totp')
    return err(res, 401, 'challenge_expired', 'Étape expirée, recommencez la connexion');
  if (body.code !== '123456') return err(res, 401, 'invalid_code', 'Code invalide');
  challenges.delete(body.challengeId);
  return send(res, 200, { status: 'ok' }, login(res, 'u-admin'));
});
route('POST', '/api/auth/logout', ({ res }) =>
  send(
    res,
    200,
    { ok: true },
    { 'Set-Cookie': ['mock_sid=; Path=/; Max-Age=0', 'mock_logout=1; Path=/'] },
  ),
);
function edLoginStart(body, res, purpose, done) {
  if (!ED_SERVER) return err(res, 502, 'ecoledirecte_relay', 'Relais École Directe non configuré');
  if (body.identifiant === 'faux')
    return err(res, 401, 'invalid_credentials', 'Identifiants École Directe invalides');
  if (body.identifiant === 'qcm') {
    const id = randomUUID();
    challenges.set(id, purpose);
    return {
      status: 'ecoledirecte_mfa',
      challengeId: id,
      question: 'Quel est le mois de naissance de l’élève ?',
      propositions: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin'],
    };
  }
  return done();
}
function edLoginMfa(body, res, purpose, done) {
  if (challenges.get(body.challengeId) !== purpose)
    return err(res, 401, 'challenge_expired', 'Étape expirée, recommencez la connexion');
  challenges.delete(body.challengeId);
  if (body.choice !== 2)
    return err(res, 401, 'mfa_failed', 'Mauvaise réponse à la question de sécurité');
  return done();
}
route('POST', '/api/auth/ecoledirecte/login', ({ body, res }) =>
  edLoginStart(body, res, 'login', () =>
    body.identifiant === 'totp' || adminLoginTotp()
      ? { status: 'totp_required', challengeId: totpChallenge() }
      : send(res, 200, { status: 'ok' }, login(res, 'u-admin')),
  ),
);
route('POST', '/api/auth/ecoledirecte/mfa', ({ body, res }) =>
  edLoginMfa(body, res, 'login', () => send(res, 200, { status: 'ok' }, login(res, 'u-admin'))),
);
route('POST', '/api/auth/google/fedcm/start', () => ({
  clientId: 'mock-client-id',
  nonce: 'mock-nonce',
}));
route('POST', '/api/auth/google/fedcm', ({ res }) => {
  if (process.env.MOCK_GOOGLE_TOTP === '1' || userStates['u-admin'].totp) {
    return { status: 'totp_required', challengeId: totpChallenge() };
  }
  return send(res, 200, { status: 'ok' }, login(res, 'u-admin'));
});
route('GET', '/api/auth/google/login', ({ res }) => {
  if (process.env.MOCK_GOOGLE_TOTP === '1' || adminLoginTotp()) {
    res.writeHead(302, { Location: `/login#totp=${totpChallenge()}` });
    res.end();
    return;
  }
  res.writeHead(302, { Location: '/app', 'Set-Cookie': login(res, 'u-admin')['Set-Cookie'] });
  res.end();
});
route('GET', /^\/api\/auth\/invitation\/(.+)$/, ({ match, res }) =>
  match[1] === 'expire'
    ? err(res, 410, 'invalid', 'Lien invalide')
    : {
        kind: match[1].startsWith('reset') ? 'reset' : 'invite',
        needsUsername: false,
        identities: match[1].startsWith('reset')
          ? [
              { id: 'i-g', provider: 'google', label: 'camille.dupont@gmail.com' },
              { id: 'i-ed', provider: 'ecoledirecte', label: 'Camille Dupont' },
            ]
          : [],
        expiresAt: new Date(Date.now() + DAY).toISOString(),
      },
);
route('POST', '/api/auth/register', ({ body, res }) => {
  if (!users.some((u) => u.id === 'u-invite')) {
    users.push({
      id: 'u-invite',
      displayName: body.displayName || 'Inès Invitée',
      role: 'user',
      active: true,
      createdAt: new Date().toISOString(),
    });
    identities['u-invite'] = [
      { id: 'i-inv', provider: 'password', label: body.username ?? 'invite', createdAt: nowIso() },
    ];
  }
  // Un compte créé par invitation démarre l'assistant (un nouvel invité repart de zéro).
  userStates['u-invite'] = newUserState({ onboarding: freshOnboarding() });
  return send(res, 200, { status: 'ok' }, login(res, 'u-invite'));
});
route('POST', '/api/auth/reset-password', () => ({ ok: true }));
function registerEd(res) {
  if (!users.some((u) => u.id === 'u-invite')) {
    users.push({
      id: 'u-invite',
      displayName: 'Camille Dupont',
      role: 'user',
      active: true,
      createdAt: new Date().toISOString(),
    });
    identities['u-invite'] = [
      { id: 'i-inv', provider: 'ecoledirecte', label: 'Camille Dupont', createdAt: nowIso() },
    ];
  }
  userStates['u-invite'] = newUserState({
    ed: { linked: true, selectedStudentId: 1201, needsReauth: false },
    onboarding: freshOnboarding(),
  });
  return send(res, 201, { status: 'ok' }, login(res, 'u-invite'));
}
route('POST', '/api/auth/ecoledirecte/register', ({ body, res }) =>
  body.acceptPrivacy !== true
    ? err(res, 400, 'validation_error', 'Vous devez accepter la politique de confidentialité')
    : edLoginStart(body, res, 'register', () => registerEd(res)),
);
route('POST', '/api/auth/ecoledirecte/register/mfa', ({ body, res }) =>
  edLoginMfa(body, res, 'register', () => registerEd(res)),
);

// Compte
const needUser = (handler) => (ctx) =>
  ctx.user ? handler(ctx) : err(ctx.res, 401, 'unauthorized', 'Authentification requise');
let reauthNeeded = flag('MOCK_REAUTH', '0');
const needRecentAuth = (handler) =>
  needUser((ctx) =>
    reauthNeeded
      ? err(
          ctx.res,
          403,
          'password_confirmation_required',
          'Confirmez votre mot de passe pour continuer.',
        )
      : handler(ctx),
  );
route(
  'POST',
  '/api/account/reauth',
  needUser(({ body, res }) =>
    body.password === 'faux'
      ? err(res, 400, 'invalid_password', 'Mot de passe incorrect')
      : ((reauthNeeded = false), { ok: true }),
  ),
);
route(
  'GET',
  '/api/account',
  needUser(({ user }) => ({
    user: { id: user.id, displayName: user.displayName, role: user.role },
    identities: identities[user.id] ?? [],
    totpEnabled: current.totp,
    totpLoginRequired: current.totp && current.totpLogin,
    hasPassword: current.hasPassword,
  })),
);
route(
  'PATCH',
  '/api/account/preferences',
  needUser(({ body, res }) => {
    const pages = ['dashboard', 'homeworks', 'agenda', 'grades', 'messaging', 'gmail'];
    if (body.homePage !== undefined && !pages.includes(body.homePage))
      return err(res, 400, 'validation_error', 'Page d’accueil inconnue');
    Object.assign(current, body);
    return { ok: true, ...body };
  }),
);

// Assistant de première connexion
route(
  'GET',
  '/api/onboarding',
  needUser(() => current.onboarding),
);
route(
  'PATCH',
  '/api/onboarding',
  needUser(({ body, res }) => {
    const types = ['goto', 'advance', 'skip', 'complete', 'dismiss', 'restart'];
    if (!types.includes(body.type)) return err(res, 400, 'validation_error', 'Action inconnue');
    current.onboarding = reduceOnboarding(current.onboarding, body);
    return current.onboarding;
  }),
);
route(
  'POST',
  '/api/account/privacy/accept',
  needUser(({ user }) => {
    if (userStates[user.id]) userStates[user.id].privacyAccepted = true;
    return { ok: true };
  }),
);
route(
  'PATCH',
  '/api/account/profile',
  needUser(({ user, body }) => {
    user.displayName = body.displayName ?? user.displayName;
    return { ok: true };
  }),
);
route(
  'POST',
  '/api/account/password',
  needUser(() => ((current.hasPassword = true), { ok: true })),
);
route(
  'POST',
  '/api/account/totp/setup',
  needRecentAuth(() => ({
    secret: 'JBSWY3DPEHPK3PXP',
    otpauthUri: 'otpauth://totp/Panel:demo?secret=JBSWY3DPEHPK3PXP&issuer=Panel',
  })),
);
route(
  'POST',
  '/api/account/totp/enable',
  needRecentAuth(({ body, res }) =>
    body.code === '123456'
      ? ((current.totp = true), (current.totpLogin = true), { ok: true })
      : err(res, 400, 'invalid_code', 'Code invalide'),
  ),
);
route(
  'POST',
  '/api/account/totp/disable',
  needUser(() => {
    Object.assign(current, { totp: false, adminUnlockedUntil: 0, trustedDevices: [] });
    return { ok: true };
  }),
);
route(
  'PATCH',
  '/api/account/totp/login',
  needUser(({ body, res }) =>
    body.required || body.code === '123456'
      ? ((current.totpLogin = body.required), { ok: true })
      : err(res, 400, 'invalid_totp', 'Code invalide'),
  ),
);
route(
  'POST',
  '/api/account/sessions/revoke-others',
  needUser(() => ({ ok: true, revoked: 2 })),
);
route(
  'DELETE',
  /^\/api\/account\/identities\/(.+)$/,
  needRecentAuth(({ user, match }) => {
    identities[user.id] = (identities[user.id] ?? []).filter((i) => i.id !== match[1]);
    if (match[1] === 'i-ed') edState.linked = false;
    return { ok: true };
  }),
);

// Google
route(
  'GET',
  '/api/google/status',
  needUser(() => ({
    enabled: GOOGLE,
    gmailEnabled: GOOGLE,
    linked: GOOGLE && current.google.linked,
    email: GOOGLE && current.google.linked ? 'alex.martin@example.com' : null,
    features: {
      calendar: GOOGLE && current.google.calendar,
      gmail: GOOGLE && current.google.gmail,
      gmail_send: GOOGLE && current.google.gmail_send,
      gmail_modify: GOOGLE && current.google.gmail_modify,
    },
    needsReauth: false,
  })),
);
// Site ouvert par l'application Android : tout jeton est accepté, sauf « expire ».
route(
  'POST',
  '/api/auth/web-handoff',
  needUser(() => ({ token: 'jeton-factice' })),
);
route('POST', '/api/auth/web-handoff/open', ({ body, res }) =>
  body.token === 'expire'
    ? err(res, 401, 'invalid_handoff', 'Ce lien a expiré : recommencez depuis l’application.')
    : { ok: true },
);
route(
  'POST',
  '/api/google/connect',
  needUser(({ body }) => {
    // Le retour de Google est simulé : la fonctionnalité est accordée tout de suite.
    if (['calendar', 'gmail', 'gmail_send', 'gmail_modify'].includes(body.feature)) {
      current.google.linked = true;
      current.google[body.feature] = true;
    }
    return { url: '/settings?google=ok' };
  }),
);
route(
  'POST',
  '/api/google/revoke',
  needUser(() => ({ ok: true })),
);

// École Directe : rattachement et données
route(
  'GET',
  '/api/ecoledirecte/status',
  needUser(() => edStatus()),
);
route(
  'POST',
  '/api/ecoledirecte/link',
  needUser(({ body, res }) =>
    edLoginStart(
      body,
      res,
      'link',
      () => (
        (edState.linked = true),
        (edState.needsReauth = false),
        (edState.passwordSaved = body.rememberPassword === true),
        { status: 'ok' }
      ),
    ),
  ),
);
route(
  'POST',
  '/api/ecoledirecte/link/mfa',
  needUser(({ body, res }) =>
    edLoginMfa(
      body,
      res,
      'link',
      () => (
        (edState.linked = true),
        (edState.needsReauth = false),
        (edState.passwordSaved = body.rememberPassword === true),
        { status: 'ok' }
      ),
    ),
  ),
);
route(
  'DELETE',
  '/api/ecoledirecte/password',
  needUser(() => ((edState.passwordSaved = false), { ok: true })),
);
route(
  'PUT',
  '/api/ecoledirecte/student',
  needUser(({ body }) => ((edState.selectedStudentId = body.studentId), { ok: true })),
);
route(
  'POST',
  '/api/ecoledirecte/sync',
  // Les devoirs ne sont plus copiés en tâches : seules les notes sont enregistrées.
  needUser(() => ({ ok: true, homework: homework.length, grades: 17 })),
);
const edGuard = (handler) =>
  needUser((ctx) => {
    // Données Pronote : mêmes réponses (format École Directe), autre rattachement.
    if (ctx.pronote) {
      const p = current.pronote;
      if (!p.linked) return err(ctx.res, 404, 'pronote_not_linked', 'Pronote non rattaché');
      if (p.needsReauth)
        return err(ctx.res, 409, 'reauth_required', 'Session Pronote expirée : reconnectez-vous');
      return handler(ctx);
    }
    if (!edState.linked) return err(ctx.res, 404, 'ed_not_linked', 'École Directe non rattaché');
    if (edState.needsReauth)
      return err(
        ctx.res,
        409,
        'reauth_required',
        'Session École Directe expirée : reconnectez-vous',
      );
    return handler(ctx);
  });
route(
  'GET',
  '/api/ecoledirecte/grades',
  edGuard(() => ({
    grades: grades().notes.map((n) => ({
      ref: `1201:${n.id}`,
      subject: n.libelleMatiere,
      title: n.devoir,
      date: n.date,
      value: n.valeur,
      outOf: n.noteSur,
      coef: n.coef,
      classAvg: n.moyenneClasse,
      skills: n.elementsProgramme.map((s) => ({
        id: String(s.idElemProg),
        name: s.libelleCompetence,
        level: /^[1-4]$/.test(s.valeur) ? Number(s.valeur) : null,
      })),
    })),
  })),
);
route(
  'GET',
  '/api/ecoledirecte/notes',
  edGuard(() => grades()),
);
/** Objectifs de moyenne, par élève (gardés le temps du serveur : retrouvés après un rechargement). */
const gradeGoals = new Map();
const GOALS_PATH = /^\/api\/ecoledirecte\/goals\/(\d+)$/;
const goalsOf = ({ match, pronote }) => {
  const key = `${pronote ? 'pronote' : 'ed'}:${match[1]}`;
  if (!gradeGoals.has(key)) gradeGoals.set(key, []);
  return gradeGoals.get(key);
};
const removeGoal = (list, { period, subject }) => {
  const i = list.findIndex((g) => g.period === period && g.subject === subject);
  if (i >= 0) list.splice(i, 1);
};
route(
  'GET',
  GOALS_PATH,
  edGuard((ctx) => ({ goals: goalsOf(ctx) })),
);
route(
  'PUT',
  GOALS_PATH,
  edGuard((ctx) => {
    removeGoal(goalsOf(ctx), ctx.body);
    goalsOf(ctx).push(ctx.body);
    return { ok: true };
  }),
);
route(
  'DELETE',
  GOALS_PATH,
  edGuard((ctx) => {
    removeGoal(goalsOf(ctx), Object.fromEntries(ctx.query));
    return { ok: true };
  }),
);
route(
  'GET',
  '/api/ecoledirecte/timeline',
  edGuard(() => ({
    timeline: [
      {
        date: isoDate(addDays(today, -1)),
        typeElement: 'Note',
        titre: 'Nouvelle évaluation',
        soustitre: 'MATHEMATIQUES',
        contenu: 'Interrogation — dérivation',
      },
      {
        date: isoDate(today),
        typeElement: 'Messagerie',
        titre: 'Nouveau message',
        soustitre: 'M. Fontaine',
        contenu: 'Sortie au musée des sciences',
      },
    ],
  })),
);
route(
  'GET',
  '/api/ecoledirecte/homework',
  edGuard(({ pronote }) => ({
    days: homeworkList(pronote),
    ...(pronote && { complete: true }),
  })),
);
route(
  'GET',
  /^\/api\/ecoledirecte\/homework\/(\d{4}-\d{2}-\d{2})$/,
  edGuard(({ match, pronote }) => homeworkDay(match[1], pronote)),
);
// Tâche dérivée d'un devoir (créée à la demande pour le planifier), même tâche à chaque appel.
route(
  'POST',
  /^\/api\/ecoledirecte\/homework\/(\d+)\/task$/,
  needUser(({ match, body, res, pronote }) => {
    if (pronote ? !current.pronote.linked : !edState.linked)
      return pronote
        ? err(res, 404, 'pronote_not_linked', 'Pronote non rattaché')
        : err(res, 404, 'ed_not_linked', 'École Directe non rattaché');
    // Même espace de noms que l'API : `pronote:{élève}:{devoir}` pour Pronote (homeworkRef).
    const sourceRef = `${pronote ? 'pronote:' : ''}${edState.selectedStudentId}:${match[1]}`;
    const title = `${body.subject} — devoir pour le ${body.date.split('-').reverse().slice(0, 2).join('/')}`;
    const dueAt = at(new Date(`${body.date}T00:00:00`), 23, 59).toISOString();
    let t = tasks.find((x) => x.source === 'ecoledirecte' && x.sourceRef === sourceRef);
    if (t) Object.assign(t, { title, dueAt, updatedAt: nowIso() });
    else {
      t = {
        ...TASK_DEFAULTS,
        id: randomUUID(),
        title,
        description: null,
        estimatedMinutes: null,
        priority: 'normal',
        dueAt,
        status: 'todo',
        source: 'ecoledirecte',
        sourceRef,
        sourceUrl: null,
        scheduledStart: null,
        scheduledEnd: null,
        calendarEventId: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      tasks.unshift(t);
    }
    return { task: t };
  }),
);
route(
  'PUT',
  '/api/ecoledirecte/homework/done',
  edGuard(({ body, pronote }) => {
    for (const h of homeworkOf(pronote)) {
      if (body.done?.includes(h.id)) h.done = true;
      if (body.notDone?.includes(h.id)) h.done = false;
    }
    for (const t of tasks)
      if (t.sourceRef) {
        const id = Number(t.sourceRef.split(':').at(-1));
        if (body.done?.includes(id)) t.status = 'done';
        if (body.notDone?.includes(id) && t.status === 'done') t.status = 'todo';
      }
    return { ok: true };
  }),
);
route(
  'GET',
  '/api/ecoledirecte/timetable/courses',
  edGuard(({ query }) => ({
    courses: courses(
      new Date(`${query.get('start')}T00:00:00`),
      new Date(`${query.get('end')}T23:59:59`),
    ),
  })),
);
route(
  'GET',
  '/api/ecoledirecte/messages',
  edGuard(({ query, pronote }) => {
    const folder = query.get('folder') ?? 'received';
    const classeur = Number(query.get('classeur') ?? 0);
    const received = edMessages
      .filter((m) => (classeur ? m.folder === classeur : m.folder === 0 || m.folder > 0))
      .map(messageSummary);
    return {
      // Pronote : discussions reçues seulement, sans classeurs (comme routes/pronote.ts).
      classeurs: pronote ? [] : edFolders,
      messages: {
        received: folder === 'received' ? received : [],
        sent:
          folder === 'sent'
            ? edSent.map((m) => ({
                ...messageSummary({
                  ...m,
                  from: 'Alex Martin',
                  role: 'F',
                  read: true,
                  folder: -1,
                  files: [],
                }),
                to: [{ name: m.to, role: 'A' }],
              }))
            : [],
        archived:
          folder === 'archived'
            ? edMessages.filter((m) => m.folder === -2).map(messageSummary)
            : [],
        draft: [],
      },
    };
  }),
);
route(
  'GET',
  '/api/ecoledirecte/messages/recipients',
  edGuard(({ res }) => {
    if (process.env.MOCK_ED_CONTACTS === 'error')
      return err(res, 502, 'ecoledirecte_error', 'École Directe est en erreur');
    return { recipients: process.env.MOCK_ED_CONTACTS === '0' ? [] : edRecipients };
  }),
);
route(
  'POST',
  '/api/ecoledirecte/messages/send',
  edGuard(({ body, res }) => {
    if (/refus/i.test(body.subject))
      return err(res, 502, 'ed_send_refused', 'École Directe a refusé l’envoi du message.');
    const to = body.recipients.map(
      ({ type, id }) => edRecipients.find((r) => r.type === type && r.id === id).name,
    );
    edSent.unshift({
      id: 900 + edSent.length,
      subject: body.subject,
      to: to.join(', '),
      days: 0,
      body: `<p>${body.body.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
    });
    res.statusCode = 201;
    return { ok: true };
  }),
);
route(
  'GET',
  /^\/api\/ecoledirecte\/messages\/(\d+)$/,
  edGuard(({ match, res }) => {
    const id = Number(match[1]);
    const m = edMessages.find((x) => x.id === id) ?? edSent.find((x) => x.id === id);
    if (!m) return err(res, 404, 'not_found', 'Message introuvable');
    if ('read' in m) m.read = true;
    return {
      ...messageSummary({ files: [], read: true, folder: 0, role: 'P', from: 'Alex Martin', ...m }),
      content: b64(m.body),
    };
  }),
);
for (const action of ['unread', 'archive', 'unarchive', 'delete', 'move'])
  route(
    'POST',
    `/api/ecoledirecte/messages/${action}`,
    edGuard(() => ({ ok: true })),
  );
route(
  'POST',
  '/api/ecoledirecte/folders',
  edGuard(({ body }) => {
    const folder = { id: 100 + edFolders.length, libelle: body.name };
    edFolders.push(folder);
    return { folder };
  }),
);
route(
  'PATCH',
  /^\/api\/ecoledirecte\/folders\/(\d+)$/,
  edGuard(() => ({ ok: true })),
);
route(
  'DELETE',
  /^\/api\/ecoledirecte\/folders\/(\d+)$/,
  edGuard(() => ({ ok: true })),
);
route(
  'GET',
  '/api/ecoledirecte/schoollife',
  edGuard(() => ({
    absencesRetards: [
      {
        id: 1,
        typeElement: 'Retard',
        date: '2026-10-06',
        displayDate: 'lundi 6 octobre 2026',
        libelle: '10 minutes',
        motif: 'Transport',
        justifie: true,
        commentaire: '',
        par: 'Vie scolaire',
      },
      {
        id: 2,
        typeElement: 'Absence',
        date: '2026-11-14',
        displayDate: 'vendredi 14 novembre 2026',
        libelle: '1 demi-journée',
        motif: 'Rendez-vous médical',
        justifie: true,
        commentaire: '',
        par: 'Vie scolaire',
      },
    ],
    sanctionsEncouragements: [
      {
        id: 3,
        typeElement: 'Punition',
        date: '2026-10-20',
        displayDate: 'lundi 20 octobre 2026',
        libelle: 'Travail supplémentaire',
        motif: 'Travail non fait',
        justifie: false,
        commentaire: '',
        aFaire: 'Exercices 1 à 5',
        par: 'M. Robert',
      },
    ],
  })),
);
route(
  'GET',
  '/api/ecoledirecte/documents',
  edGuard(() => ({
    administratifs: [
      {
        id: 31,
        libelle: 'Certificat de scolarité 2026-2027',
        date: '2026-09-10',
        type: 'ADMINISTRATIF',
      },
    ],
    notes: [
      { id: 32, libelle: 'Relevé de notes — 1er trimestre', date: '2026-12-01', type: 'NOTES' },
    ],
    viescolaire: [],
    entreprises: [],
    factures: [
      { id: 33, libelle: 'Facture restauration — novembre', date: '2026-11-30', type: 'FACTURES' },
    ],
  })),
);
route(
  'GET',
  /^\/api\/ecoledirecte\/files\/([A-Z_]+)\/([A-Za-z0-9._-]+)$/,
  edGuard(({ res, query }) => {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${(query.get('name') ?? 'fichier').replace(/[^\w.-]/g, '_')}"`,
    });
    res.end('%PDF-1.4\n% fichier de démonstration\n');
  }),
);

// Tâches, calendrier, réglages
route(
  'GET',
  '/api/tasks',
  needUser(({ query }) => {
    const status = query.get('status');
    return {
      tasks: tasks
        .filter((t) => !status || t.status === status)
        .map((t) => ({ ...TASK_DEFAULTS, ...t })),
      revisionPlans,
      revisionRemovals: removals,
    };
  }),
);
route(
  'POST',
  '/api/tasks',
  needUser(({ body }) => {
    const t = {
      id: randomUUID(),
      description: null,
      estimatedMinutes: null,
      priority: 'normal',
      dueAt: null,
      status: 'todo',
      source: 'manual',
      sourceUrl: null,
      scheduledStart: null,
      scheduledEnd: null,
      calendarEventId: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      ...TASK_DEFAULTS,
      ...body,
    };
    if (t.status === 'done') t.completedAt = nowIso();
    if (!t.linkedRef) Object.assign(t, { linkedRef: null, linkedDate: null, linkedSubject: null });
    tasks.unshift(t);
    return { task: t };
  }),
);
route(
  'GET',
  /^\/api\/tasks\/([^/]+)$/,
  needUser(({ match, res }) => {
    const t = tasks.find((x) => x.id === match[1]);
    return t ? { task: t } : err(res, 404, 'not_found', 'Introuvable');
  }),
);
route(
  'PATCH',
  /^\/api\/tasks\/([^/]+)$/,
  needUser(({ match, body, res }) => {
    const t = tasks.find((x) => x.id === match[1]);
    if (!t) return err(res, 404, 'not_found', 'Introuvable');
    if (body.status && body.status !== t.status)
      t.completedAt = body.status === 'done' ? nowIso() : null;
    Object.assign(t, body, { updatedAt: nowIso() });
    if (!t.linkedRef) Object.assign(t, { linkedDate: null, linkedSubject: null });
    if (t.calendarState) sendSessions([t]);
    return { task: t };
  }),
);
route(
  'DELETE',
  /^\/api\/tasks\/([^/]+)$/,
  needUser(({ match }) => {
    const result = removeSessions((t) => t.id === match[1]);
    return { ok: true, ...result };
  }),
);

// Google Agenda simulé pour les séances de révision. MOCK_CALENDAR=partial : le deuxième envoi échoue ;
// down : tous échouent. `POST /api/mock/calendar` règle les échecs et simule un changement fait dans Google Agenda.
let removals = [];
let failing = { partial: [2], down: 'all' }[process.env.MOCK_CALENDAR] ?? [];
let calendarWrites = 0;
let calendarEdits = [];
const CALENDAR_ERROR = 'Google est momentanément indisponible';
const written = () => failing !== 'all' && !failing.includes(++calendarWrites);
function sendSessions(sessions) {
  for (const t of [...sessions].reverse()) {
    if (t.calendarState !== 'pending' && t.updatedAt === t.sentAt) continue;
    if (written())
      Object.assign(t, {
        calendarState: 'synced',
        calendarEventId: `panel${t.id}`,
        sentAt: t.updatedAt,
      });
    else t.calendarState = 'pending';
  }
  removals = removals.filter(() => !written());
  return tasks.some((t) => t.calendarState === 'pending') || removals.length > 0
    ? CALENDAR_ERROR
    : null;
}
function removeSessions(match) {
  const gone = tasks.filter(match);
  tasks = tasks.filter((t) => !match(t));
  dropEmptyPlans();
  removals.push(
    ...gone
      .filter((t) => t.calendarState)
      .map((t) => ({ id: t.id, homeworkRef: t.linkedRef, start: t.scheduledStart })),
  );
  const calendarError = removals.length > 0 ? sendSessions([]) : null;
  return { removals, calendarError };
}
route(
  'POST',
  '/api/mock/calendar',
  needUser(({ body }) => {
    if (body.fail) [failing, calendarWrites] = [body.fail, 0];
    if (body.edit) calendarEdits.push(body.edit);
    return { ok: true };
  }),
);
route(
  'POST',
  '/api/revision/sync',
  needUser(() => {
    const waiting = tasks.filter((t) => t.calendarState === 'pending');
    const before = waiting.length + removals.length;
    const calendarError = before > 0 ? sendSessions(waiting) : null;
    const edits = calendarEdits;
    calendarEdits = [];
    for (const { id, start, minutes } of edits) {
      if (start)
        Object.assign(tasks.find((t) => t.id === id) ?? {}, sessionTimes({ start, minutes }));
      else tasks = tasks.filter((t) => t.id !== id);
    }
    dropEmptyPlans();
    return { changed: before > 0 || edits.length > 0, calendarError };
  }),
);
route(
  'POST',
  /^\/api\/revision\/plans\/([^/]+)\/sync$/,
  needUser(({ match }) => {
    const plan = revisionPlans.find((p) => p.id === match[1]);
    const sessions = planSessions(plan.id);
    for (const t of sessions)
      if (!t.calendarState && t.status !== 'done') t.calendarState = 'pending';
    const calendarError = sendSessions(sessions.filter((t) => t.calendarState === 'pending'));
    return { plan, tasks: planSessions(plan.id), created: false, removals, calendarError };
  }),
);

// Contrôle déplacé (`day`, en jours d'école), ressaisi (`newId`) ou annulé (`remove`) par le professeur ;
// `restore` : tous les devoirs reviennent à leur état de départ.
const originalHomework = homework.map((h) => ({ ...h }));
route(
  'POST',
  '/api/mock/homework',
  needUser(({ body: { id, day, newId, remove, restore } }) => {
    if (restore) homework.splice(0, homework.length, ...originalHomework.map((h) => ({ ...h })));
    const index = homework.findIndex((h) => h.id === id);
    if (remove) homework.splice(index, 1);
    else if (index >= 0)
      Object.assign(homework[index], { day: day ?? homework[index].day, id: newId ?? id });
    return { ok: true };
  }),
);

// Plans de révision : mêmes règles que apps/api/src/services/revision.ts (la répartition est dans la fenêtre).
const MINUTE = 60_000;
/** Cours, événements et séances des autres plans avant le contrôle. */
const revisionBusy = (from, to, planId, google) => {
  const own = new Set(tasks.filter((t) => t.planId === planId).map((t) => t.calendarEventId));
  return [
    ...courseHours(from, to).map((c) => ({ ...c, kind: 'course', label: c.matiere })),
    ...(GOOGLE && google ? calendarEvents(from, to) : [])
      .filter((e) => !own.has(e.id) && !isCancelledCourse(e))
      .map((e) => ({ start: e.start, end: e.end, kind: 'event', label: e.title })),
    ...revisionSessions(planId).map((t) => ({
      start: t.scheduledStart,
      end: t.scheduledEnd,
      kind: 'session',
      label: t.title,
    })),
  ].map(({ start, end, kind, label }) => ({
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    kind,
    label,
  }));
};
const REVISION_STATE = process.env.MOCK_REVISION ?? '';
route(
  'GET',
  '/api/revision/availability',
  needUser(async ({ query, res }) => {
    if (REVISION_STATE === 'loading') await new Promise((r) => setTimeout(r, 60_000));
    const google = query.get('google') !== '0';
    if (REVISION_STATE === 'google' && google)
      return err(res, 502, 'google_error', 'Google est momentanément indisponible.');
    // Jamais de séance pendant un cours : sans emploi du temps complet, aucune proposition.
    const issue = coursesIssue();
    if (issue?.reason === 'student')
      return err(res, 409, 'student_required', 'Choisissez un élève');
    if (issue?.reason === 'reauth')
      return err(res, 409, 'reauth_required', 'Session expirée : reconnectez-vous');
    if (issue && issue.reason !== 'outdated')
      return err(res, 502, 'timetable_unavailable', 'L’emploi du temps ne répond pas.');
    const exam = new Date(`${query.get('examDate')}T00:00:00`);
    const from = new Date(Math.max(Date.now(), addDays(exam, -14)));
    const planId = query.get('planId');
    if (exam <= from) return { timezone: TZ, slots: [], busy: [], coursesIssue: null, ...aiInfo() };
    return {
      timezone: TZ,
      slots: freeSlots(from, exam, planId).filter((s) => Date.parse(s.start) < exam),
      busy: revisionBusy(at(from, 0), exam, planId, google),
      coursesIssue: issue,
      ...aiInfo(),
    };
  }),
);
const OBJECTIVES = [
  'Relire le cours et refaire une fiche avec les définitions et les formules.',
  'Refaire sans aide les exercices corrigés en classe, puis noter les erreurs.',
  'Reprendre les points encore fragiles et se réciter la fiche.',
];
// Comme services/revision-objectives.ts. Une IA en panne (MOCK_AI=quota, etc.) refuse.
route(
  'POST',
  '/api/revision/objectives',
  needUser(async ({ body, res }) => {
    if (!ai || ai.provider === 'ovh') return err(res, 404, 'ai_not_linked', 'Aucune IA reliée');
    await new Promise((r) => setTimeout(r, 600));
    if (ai.status === 'invalid_key')
      return err(res, 400, 'ai_invalid_key', 'Cette clé API est refusée par le fournisseur.');
    if (ai.status !== 'ok')
      return err(res, 502, 'ai_quota', 'Quota ou crédit épuisé chez le fournisseur.');
    const last = body.sessions.length - 1;
    return {
      objectives: body.sessions.map((_, i) => OBJECTIVES[i === last ? 2 : Math.min(i, 1)]),
    };
  }),
);
/** Avec l'IA sans clé, c'est le navigateur qui demande les objectifs. */
const aiInfo = () =>
  ai?.provider === 'ovh' ? { aiLinked: false, aiKeyless: true } : { aiLinked: Boolean(ai) };
/** Séances prises par un cours ou un événement : `issues` comme l'API, sinon `null`. */
function busySession(res, sessions, examDate, planId, google) {
  const issues = sessions.flatMap((s, i) => {
    const [start, end] = [Date.parse(s.start), Date.parse(s.start) + s.minutes * MINUTE];
    const hit = revisionBusy(today, new Date(`${examDate}T00:00:00`), planId, google).find(
      (b) => Date.parse(b.start) < end && Date.parse(b.end) > start,
    );
    if (!hit) return [];
    const message =
      hit.kind === 'course'
        ? `Vous avez cours à cette heure : ${hit.label}.`
        : `Déjà pris dans votre agenda : ${hit.label}.`;
    return [{ path: `sessions.${i}`, message }];
  });
  if (issues.length === 0) return null;
  res.writeHead(409, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 'slot_busy', message: issues[0].message, issues } }));
  return issues;
}
const sessionTimes = (s) => {
  const end = new Date(Date.parse(s.start) + s.minutes * MINUTE);
  return {
    scheduledStart: new Date(s.start).toISOString(),
    scheduledEnd: end.toISOString(),
    estimatedMinutes: s.minutes,
    dueAt: at(end, 23, 59).toISOString(),
  };
};
const newSession = (plan, s, inCalendar) => ({
  ...TASK_DEFAULTS,
  id: randomUUID(),
  title: `Réviser : ${plan.subject}`,
  description: s.objective ?? null,
  priority: 'normal',
  status: 'todo',
  source: 'manual',
  sourceUrl: null,
  calendarEventId: null,
  createdAt: nowIso(),
  updatedAt: nowIso(),
  linkedRef: plan.homeworkRef,
  linkedDate: plan.examDate,
  linkedSubject: plan.subject,
  planId: plan.id,
  calendarState: inCalendar ? 'pending' : null,
  ...sessionTimes(s),
});
const planSessions = (id) =>
  tasks
    .filter((t) => t.planId === id)
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart));
route(
  'POST',
  '/api/revision/plans',
  needUser(({ body, res }) => {
    const existing = revisionPlans.find((p) => p.homeworkRef === body.homeworkRef);
    if (existing)
      return {
        plan: existing,
        tasks: planSessions(existing.id),
        created: false,
        removals,
        calendarError: null,
      };
    if (busySession(res, body.sessions, body.examDate, null, body.google)) return undefined;
    const { homeworkRef, subject, examDate } = body;
    const plan = { id: randomUUID(), homeworkRef, subject, examDate, dismissedChange: null };
    revisionPlans.push(plan);
    const inCalendar = GOOGLE && body.google;
    const added = body.sessions.map((s) => newSession(plan, s, inCalendar));
    tasks.unshift(...added);
    const calendarError = inCalendar ? sendSessions([...added].reverse()) : null;
    return { plan, tasks: planSessions(plan.id), created: true, removals, calendarError };
  }),
);
route(
  'PATCH',
  /^\/api\/revision\/plans\/([^/]+)$/,
  needUser(({ match, body }) => ({
    plan: Object.assign(
      revisionPlans.find((p) => p.id === match[1]),
      { dismissedChange: body.dismissedChange },
    ),
  })),
);
route(
  'PUT',
  /^\/api\/revision\/plans\/([^/]+)$/,
  needUser(({ match, body, res }) => {
    const plan = revisionPlans.find((p) => p.id === match[1]);
    if (!plan) return err(res, 404, 'not_found', 'Plan introuvable');
    if (busySession(res, body.sessions, body.examDate, plan.id, body.google)) return undefined;
    const { homeworkRef, subject, examDate } = body;
    if (plan.homeworkRef !== homeworkRef || plan.examDate !== examDate) plan.dismissedChange = null;
    Object.assign(plan, { homeworkRef, subject, examDate });
    const inCalendar = planSessions(plan.id).some((t) => t.calendarState);
    for (const s of body.sessions) {
      const t = tasks.find((x) => x.id === s.id);
      if (!t) tasks.unshift(newSession(plan, s, inCalendar));
      else if (t.scheduledStart !== s.start || t.estimatedMinutes !== s.minutes)
        Object.assign(t, sessionTimes(s), { updatedAt: nowIso() });
      if (t && s.objective !== undefined) t.description = s.objective;
    }
    const kept = (t) =>
      t.status === 'done' ||
      body.sessions.some((s) => s.id === t.id || s.start === t.scheduledStart);
    let { calendarError } = removeSessions((t) => t.planId === plan.id && !kept(t));
    const sessions = planSessions(plan.id);
    for (const t of sessions)
      Object.assign(t, {
        linkedRef: homeworkRef,
        linkedDate: examDate,
        linkedSubject: subject,
      });
    if (inCalendar) calendarError = sendSessions(sessions.filter((t) => t.calendarState));
    return { plan, tasks: planSessions(plan.id), created: false, removals, calendarError };
  }),
);
route(
  'DELETE',
  /^\/api\/revision\/plans\/([^/]+)$/,
  needUser(({ match }) => removeSessions((t) => t.planId === match[1])),
);
route(
  'PATCH',
  /^\/api\/revision\/sessions\/([^/]+)$/,
  needUser(({ match, body, res }) => {
    const t = tasks.find((x) => x.id === match[1] && x.planId);
    if (!t) return err(res, 404, 'not_found', 'Séance introuvable');
    if (busySession(res, [body], t.linkedDate, t.planId, true)) return undefined;
    Object.assign(t, sessionTimes(body), { updatedAt: nowIso() });
    if (t.calendarState) sendSessions([t]);
    return { task: t };
  }),
);
route(
  'GET',
  '/api/calendar/events',
  needUser(({ query }) => ({
    events: calendarEvents(
      new Date(query.get('from') ?? today),
      new Date(query.get('to') ?? addDays(today, 7)),
    ),
  })),
);
route(
  'GET',
  '/api/calendar/free-slots',
  needUser(({ query }) => ({
    slots: freeSlots(
      new Date(query.get('from') ?? today),
      new Date(query.get('to') ?? addDays(today, 7)),
    ),
    coursesIssue: coursesIssue(),
  })),
);
route(
  'GET',
  '/api/calendar/cancelled-courses',
  needUser(({ query }) => ({
    events: coursesIssue()
      ? []
      : calendarEvents(new Date(query.get('from')), new Date(query.get('to'))).filter(
          isCancelledCourse,
        ),
  })),
);
route(
  'POST',
  '/api/calendar/cancelled-courses/remove',
  needUser(({ body }) => {
    body.eventIds.forEach((id) => removedEvents.add(id));
    return { removed: body.eventIds };
  }),
);
route(
  'GET',
  '/api/calendar/suggestions',
  needUser(() => {
    const slots = freeSlots(today, addDays(today, 7)).filter((s) => new Date(s.start) > new Date());
    const open = tasks.filter(
      (t) => t.status !== 'done' && !t.scheduledStart && t.estimatedMinutes,
    );
    return {
      unplanned: open.slice(slots.length).map((t) => ({ taskId: t.id, reason: 'no_slot' })),
      suggestions: open.slice(0, slots.length).map((t, i) => ({
        taskId: t.id,
        title: t.title,
        start: slots[i].start,
        end: new Date(
          new Date(slots[i].start).getTime() + t.estimatedMinutes * 60_000,
        ).toISOString(),
      })),
      coursesIssue: coursesIssue(),
    };
  }),
);
route(
  'POST',
  '/api/calendar/schedule',
  needUser(({ body, res }) => {
    const t = tasks.find((x) => x.id === body.taskId);
    if (!t) return err(res, 404, 'not_found', 'Tâche introuvable');
    Object.assign(t, {
      scheduledStart: body.start,
      scheduledEnd: body.end,
      calendarEventId: `ev-task-${t.id}`,
    });
    return {
      task: t,
      event: {
        id: t.calendarEventId,
        title: t.title,
        start: body.start,
        end: body.end,
        allDay: false,
        taskId: t.id,
      },
    };
  }),
);
route(
  'PATCH',
  /^\/api\/calendar\/events\/([^/]+)$/,
  needUser(({ match, body }) => {
    const t = tasks.find((x) => x.calendarEventId === decodeURIComponent(match[1]));
    if (t) Object.assign(t, { scheduledStart: body.start, scheduledEnd: body.end });
    return { event: { id: decodeURIComponent(match[1]), htmlLink: null } };
  }),
);
route(
  'PATCH',
  /^\/api\/calendar\/events\/([^/]+)$/,
  needUser(({ match, body }) => {
    const id = decodeURIComponent(match[1]);
    const t = tasks.find((x) => x.calendarEventId === id);
    if (t) Object.assign(t, { scheduledStart: body.start, scheduledEnd: body.end });
    return { event: { id, htmlLink: null } };
  }),
);
route(
  'DELETE',
  /^\/api\/calendar\/schedule\/([^/]+)$/,
  needUser(({ match }) => {
    const t = tasks.find((x) => x.id === match[1]);
    if (t) Object.assign(t, { scheduledStart: null, scheduledEnd: null, calendarEventId: null });
    return { ok: true };
  }),
);
route(
  'GET',
  '/api/settings',
  needUser(() => settings),
);
route(
  'PUT',
  '/api/settings',
  needUser(({ body }) => ((settings = { ...settings, ...body }), settings)),
);

// Tableau de bord
route(
  'GET',
  '/api/dashboard/today',
  needUser(() => {
    const from = today;
    const to = addDays(today, 1);
    const open = tasks.filter((t) => t.status !== 'done');
    return {
      date: isoDate(today),
      timezone: TZ,
      integrations: {
        calendar: GOOGLE,
        gmail: GOOGLE,
        googleNeedsReauth: false,
        ecoledirecte: edState.linked,
        ecoledirecteNeedsReauth: edState.needsReauth,
      },
      events: GOOGLE
        ? { ok: true, data: calendarEvents(from, to) }
        : { ok: false, error: 'google_disabled' },
      tasks: open
        .filter((t) => t.source !== 'ecoledirecte')
        .sort(
          (a, b) =>
            ['urgent', 'high', 'normal', 'low'].indexOf(a.priority) -
            ['urgent', 'high', 'normal', 'low'].indexOf(b.priority),
        ),
      mails: GOOGLE
        ? {
            ok: true,
            data: {
              messages: unreadMails().map(mailSummary),
              unreadTotal: unreadMails().length,
              toReply: mailsToReply().slice(0, 5),
              toReplyTotal: mailsToReply().length,
            },
          }
        : { ok: false, error: 'google_disabled' },
      grades: [],
    };
  }),
);
route(
  'GET',
  '/api/dashboard/week',
  needUser(({ query }) => {
    const start = query.get('start') ? new Date(`${query.get('start')}T00:00:00`) : today;
    const from = addDays(start, -((start.getDay() + 6) % 7));
    const to = addDays(from, 7);
    const days = Array.from({ length: 7 }, (_, i) => isoDate(addDays(from, i)));
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      timezone: TZ,
      days,
      events: GOOGLE
        ? { ok: true, data: calendarEvents(from, to) }
        : { ok: false, error: 'google_disabled' },
      scheduledTasks: tasks.filter((t) => t.scheduledStart),
    };
  }),
);

route(
  'GET',
  '/api/dashboard/week/travel',
  needUser(({ query }) => {
    const start = new Date(`${query.get('start')}T00:00:00`);
    const from = addDays(start, -((start.getDay() + 6) % 7));
    return GOOGLE
      ? { ok: true, data: travel(from, addDays(from, 7)) }
      : { ok: false, error: 'google_disabled' };
  }),
);
route(
  'GET',
  '/api/dashboard/today/slots',
  needUser(() => slotsSection(today, addDays(today, 1))),
);
route(
  'GET',
  '/api/dashboard/week/slots',
  needUser(({ query }) => {
    const start = new Date(`${query.get('start')}T00:00:00`);
    const from = addDays(start, -((start.getDay() + 6) % 7));
    return slotsSection(from, addDays(from, 7));
  }),
);

// Gmail
const gmailGuard = (handler) =>
  needUser((ctx) =>
    GOOGLE ? handler(ctx) : err(ctx.res, 409, 'google_disabled', 'Google n’est pas configuré'),
  );
const unknownLabel = (label) => !mailLabels.some((l) => l.id === label);
const mailScope = (feature, handler) =>
  gmailGuard((ctx) =>
    current.google[feature]
      ? handler(ctx)
      : err(ctx.res, 409, 'scope_missing', 'Autorisation Google manquante'),
  );
route(
  'GET',
  '/api/gmail/threads',
  gmailGuard(({ query, res }) => {
    const label = query.get('label') ?? 'INBOX';
    if (unknownLabel(label)) return err(res, 404, 'unknown_label', 'Libellé introuvable');
    return mailbox(label);
  }),
);
route(
  'GET',
  /^\/api\/gmail\/threads\/([^/]+)$/,
  gmailGuard(({ match, query, res }) => {
    const all = mailThread(match[1], query.get('label'));
    if (!all.length) return err(res, 404, 'not_found', 'Conversation introuvable');
    return {
      id: match[1],
      subject: all[0].subject,
      labelIds: [...new Set(all.flatMap((m) => m.labels))],
      messages: all.map((m) => ({
        ...mailSummary(m),
        replyTo: m.fromAddr,
        to: m.to,
        sent: m.labels.includes('SENT'),
        html: m.html,
        attachments: m.attachments,
      })),
    };
  }),
);
route(
  'POST',
  /^\/api\/gmail\/threads\/([^/]+)\/modify$/,
  mailScope('gmail_modify', ({ match, body, res }) => {
    const all = mails.filter(
      (m) => m.threadId === match[1] && (!body.messageId || m.id === body.messageId),
    );
    if (!all.length) return err(res, 404, 'not_found', 'Conversation introuvable');
    for (const m of all)
      m.labels = [
        ...new Set([...m.labels.filter((l) => !body.remove?.includes(l)), ...(body.add ?? [])]),
      ];
    return { ok: true };
  }),
);
route(
  'POST',
  /^\/api\/gmail\/threads\/([^/]+)\/reply$/,
  gmailGuard(({ match, body, res }) => {
    const last = mailThread(match[1], 'INBOX').at(-1);
    if (!last) return err(res, 404, 'not_found', 'Conversation introuvable');
    replyDismissed[body.needed ? 'delete' : 'add'](last.id);
    return { ok: true };
  }),
);
route(
  'POST',
  '/api/gmail/replies/analyze',
  gmailGuard(() => {
    analyzed = true;
    return mailbox('INBOX');
  }),
);
// IA sans clé : le navigateur appelle OVHcloud lui-même, l'API ne fait que préparer la requête et garder l'avis.
route(
  'POST',
  '/api/gmail/replies/keyless',
  gmailGuard(() => ({
    mails: (analyzed ? [] : mails.slice(0, 2)).map((m) => ({
      id: m.id,
      messages: [
        { role: 'system', content: 'Réponds en JSON.' },
        { role: 'user', content: JSON.stringify({ subject: m.subject }) },
      ],
    })),
  })),
);
route(
  'POST',
  '/api/gmail/replies/keyless/answers',
  gmailGuard(({ body }) => {
    if (body.error) ai = { ...ai, status: body.error === 'quota' ? 'quota' : 'error' };
    else analyzed = true;
    return mailbox('INBOX');
  }),
);
/** Modèles de démonstration de chaque fournisseur ; une clé contenant « refus » est refusée. */
const AI_MODELS = {
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'],
  openai: ['gpt-5.6-luna', 'gpt-5.6-terra'],
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash'],
  mistral: ['mistral-small-latest', 'mistral-large-latest'],
  ovh: ['Qwen3.8-27B'],
};
// Notifications push : l'abonnement est accepté, rien n'est envoyé. Clé publique inventée (point P-256 valide).
const pushSettings = { grades: true, homework: true, mails: true, reminder: true };
const pushStatus = () => ({
  publicKey:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  settings: pushSettings,
  fcm: process.env.MOCK_FCM !== '0',
});
route('GET', '/api/push', needUser(pushStatus));
route(
  'PATCH',
  '/api/push/settings',
  needUser(({ body }) => {
    Object.assign(pushSettings, body);
    return pushStatus();
  }),
);
route(
  'PUT',
  '/api/push/subscription',
  needUser(() => ({ ok: true })),
);
route(
  'DELETE',
  '/api/push/subscription',
  needUser(() => ({ ok: true })),
);
route(
  'POST',
  '/api/push/test',
  needUser(({ res }) =>
    process.env.MOCK_PUSH === 'fail'
      ? err(
          res,
          502,
          'push_unavailable',
          'Le service de notifications ne répond pas. Réessayez plus tard.',
        )
      : { ok: true },
  ),
);
route(
  'GET',
  '/api/ai',
  needUser(() => ({ settings: ai })),
);
route(
  'PUT',
  '/api/ai',
  needUser(({ body, res }) => {
    if (/refus/.test(body.apiKey))
      return err(res, 400, 'ai_invalid_key', 'Cette clé API est refusée par le fournisseur.');
    ai = { provider: body.provider, model: AI_MODELS[body.provider][0], status: 'ok' };
    analyzed = false;
    return { settings: ai };
  }),
);
route(
  'PATCH',
  '/api/ai',
  needUser(({ body }) => ({ settings: (ai = { ...ai, model: body.model }) })),
);
route(
  'DELETE',
  '/api/ai',
  needUser(() => {
    ai = null;
    return { ok: true };
  }),
);
route(
  'GET',
  '/api/ai/models',
  needUser(() => ({ models: AI_MODELS[ai.provider].map((id) => ({ id, name: id })) })),
);
route(
  'GET',
  /^\/api\/gmail\/messages\/([^/]+)\/attachments\/([\d.]+)$/,
  gmailGuard(({ match, res }) => {
    const file = mails
      .find((m) => m.id === match[1])
      ?.attachments.find((a) => a.partId === match[2]);
    if (!file) return err(res, 404, 'not_found', 'Fichier introuvable');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(`Fichier de démonstration : ${file.name}`);
  }),
);
route(
  'GET',
  '/api/gmail/image',
  gmailGuard(({ res }) => {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(MAIL_IMAGE);
  }),
);
route(
  'POST',
  /^\/api\/gmail\/messages\/([^/]+)\/task$/,
  gmailGuard(({ match, body }) => {
    const m = mails.find((x) => x.id === match[1]);
    const t = {
      ...TASK_DEFAULTS,
      id: randomUUID(),
      title: body.title ?? m?.subject ?? 'Mail',
      description: m ? `Mail de ${m.fromName}` : null,
      estimatedMinutes: body.estimatedMinutes ?? null,
      priority: body.priority ?? 'normal',
      dueAt: body.dueAt ?? null,
      status: 'todo',
      source: 'gmail',
      sourceUrl: null,
      scheduledStart: null,
      scheduledEnd: null,
      calendarEventId: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    tasks.unshift(t);
    return { task: t };
  }),
);
/** Un mail arrivé depuis la dernière lecture : seule la synchronisation directe le montre. */
let incomingMail = mail(
  'm6a',
  'th6',
  { fromName: 'Vie scolaire', fromAddr: 'vie-scolaire@lycee.example' },
  'Sortie au musée : autorisation à signer',
  0,
  ['INBOX', 'UNREAD'],
  '<p>Bonjour,</p><p>Merci de rapporter l’autorisation signée avant vendredi.</p>',
);
route(
  'POST',
  '/api/gmail/sync',
  gmailGuard(({ body, res }) => {
    const label = body.label ?? 'INBOX';
    if (unknownLabel(label)) return err(res, 404, 'unknown_label', 'Libellé introuvable');
    if (incomingMail) mails.push({ ...incomingMail, date: new Date() });
    incomingMail = null;
    return mailbox(label);
  }),
);
route(
  'POST',
  '/api/gmail/send',
  mailScope('gmail_send', ({ body }) => {
    const id = `m${randomUUID().slice(0, 8)}`;
    const replied = mails.find((m) => m.id === body.replyToMessageId);
    const html = `<p>${body.body.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
    mails.push({
      ...mail(id, replied?.threadId ?? `th${id}`, ME, body.subject, 0, ['SENT'], html),
      to: body.to,
      date: new Date(),
    });
    return { ok: true, id };
  }),
);

// Administration
/** Accessible sans code : déverrouillage et invitations. */
const adminOpen = (handler) =>
  needUser((ctx) =>
    ctx.user.role === 'admin' ? handler(ctx) : err(ctx.res, 403, 'forbidden', 'Accès refusé'),
  );
const lockedError = (res) =>
  err(res, 403, 'admin_locked', 'Validez votre code de double authentification pour continuer.');
const adminOnly = (handler) =>
  adminOpen((ctx) => (unlockSeconds() > 0 ? handler(ctx) : lockedError(ctx.res)));
route(
  'POST',
  '/api/admin/unlock',
  adminOpen(({ body, res }) => {
    if (body.code !== '123456') return err(res, 400, 'invalid_totp', 'Code invalide');
    current.adminUnlockedUntil = Date.now() + 15 * 60_000;
    current.adminUnlockedByDevice = false;
    return { ok: true, adminUnlockSeconds: 15 * 60 };
  }),
);

// Appareils de confiance : les clés ne sont pas vérifiées ici (apps/api/src/services/webauthn.ts le fait).
const challenge = () => Buffer.from(randomUUID()).toString('base64url');
const deviceDto = ({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt });
route(
  'GET',
  '/api/account/trusted-devices',
  adminOpen(() => ({ devices: current.trustedDevices.map(deviceDto) })),
);
route(
  'POST',
  '/api/account/trusted-devices/options',
  adminOpen(({ user, body, req, res }) => {
    if (body.code !== '123456') return err(res, 400, 'invalid_totp', 'Code invalide');
    return {
      rp: { id: new URL(`http://${req.headers.host}`).hostname, name: 'Panel' },
      user: {
        id: Buffer.from(user.id).toString('base64url'),
        name: user.displayName,
        displayName: user.displayName,
      },
      challenge: challenge(),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      timeout: 120_000,
      excludeCredentials: current.trustedDevices.map((d) => ({
        type: 'public-key',
        id: d.credentialId,
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        requireResidentKey: false,
        userVerification: 'required',
      },
      attestation: 'direct',
      attestationFormats: ['android-key'],
    };
  }),
);
route(
  'POST',
  '/api/account/trusted-devices',
  adminOpen(({ body }) => {
    const device = {
      id: randomUUID(),
      name: body.name,
      createdAt: nowIso(),
      lastUsedAt: null,
      credentialId: body.credential.id,
    };
    current.trustedDevices.push(device);
    return { device: deviceDto(device) };
  }),
);
route(
  'DELETE',
  /^\/api\/account\/trusted-devices\/([^/]+)$/,
  adminOpen(({ match }) => {
    current.trustedDevices = current.trustedDevices.filter((d) => d.id !== match[1]);
    return { ok: true };
  }),
);
const notTrusted = (res) =>
  err(res, 404, 'device_not_trusted', 'Cet appareil n’est pas un appareil de confiance.');
route(
  'POST',
  '/api/admin/unlock/device/options',
  adminOpen(({ body, req, res }) => {
    const devices = current.trustedDevices.filter((d) => !body.deviceId || d.id === body.deviceId);
    if (devices.length === 0) return notTrusted(res);
    return {
      rpId: new URL(`http://${req.headers.host}`).hostname,
      challenge: challenge(),
      timeout: 120_000,
      allowCredentials: devices.map((d) => ({
        type: 'public-key',
        id: d.credentialId,
        transports: ['internal'],
      })),
      userVerification: 'required',
    };
  }),
);
route(
  'POST',
  '/api/admin/unlock/device',
  adminOpen(({ body, res }) => {
    const device = current.trustedDevices.find((d) => d.credentialId === body.credential.id);
    if (!device) return notTrusted(res);
    device.lastUsedAt = nowIso();
    current.adminUnlockedUntil = Date.now() + 15 * 60_000;
    current.adminUnlockedByDevice = true;
    return { ok: true, adminUnlockSeconds: 15 * 60, deviceId: device.id };
  }),
);
route(
  'POST',
  '/api/admin/lock',
  adminOpen(() => ((current.adminUnlockedUntil = 0), { ok: true })),
);
route(
  'GET',
  '/api/admin/users',
  adminOnly(() => ({
    users: users.map((u) => ({
      ...u,
      identities: identities[u.id] ?? [],
      onboardingStatus: userStates[u.id]?.onboarding.status ?? 'idle',
      lastSeenAt: u.id === 'u-old' ? null : new Date(Date.now() - 42 * 60_000).toISOString(),
      privacyAcceptedAt: userStates[u.id]?.privacyAccepted ? u.createdAt : null,
      privacyVersion: userStates[u.id]?.privacyAccepted ? PRIVACY_POLICY_VERSION : null,
    })),
  })),
);
route(
  'POST',
  /^\/api\/admin\/users\/([^/]+)\/onboarding\/reset$/,
  adminOnly(({ match, res }) => {
    const u = users.find((x) => x.id === match[1]);
    if (!u) return err(res, 404, 'not_found', 'Utilisateur introuvable');
    if (!u.active) return err(res, 409, 'user_inactive', 'Ce compte est désactivé');
    userStates[u.id] ??= newUserState();
    userStates[u.id].onboarding = freshOnboarding();
    return { ok: true };
  }),
);
route(
  'POST',
  /^\/api\/admin\/users\/([^/]+)\/privacy\/reset$/,
  adminOnly(({ match, res }) => {
    const u = users.find((x) => x.id === match[1]);
    if (!u) return err(res, 404, 'not_found', 'Utilisateur introuvable');
    if (!u.active) return err(res, 409, 'user_inactive', 'Ce compte est désactivé');
    userStates[u.id] ??= newUserState();
    userStates[u.id].privacyAccepted = false;
    return { ok: true };
  }),
);
route(
  'POST',
  '/api/admin/privacy/reset',
  adminOnly(() => {
    for (const u of users) {
      userStates[u.id] ??= newUserState();
      userStates[u.id].privacyAccepted = false;
    }
    return { ok: true };
  }),
);
route(
  'POST',
  /^\/api\/admin\/users\/([^/]+)\/(deactivate|reactivate)$/,
  adminOnly(({ match }) => {
    const u = users.find((x) => x.id === match[1]);
    if (u) u.active = match[2] === 'reactivate';
    return { ok: true };
  }),
);
route(
  'DELETE',
  /^\/api\/admin\/users\/([^/]+)$/,
  adminOnly(({ match }) => {
    const i = users.findIndex((x) => x.id === match[1]);
    if (i >= 0) users.splice(i, 1);
    return { ok: true };
  }),
);
route(
  'PATCH',
  /^\/api\/admin\/users\/([^/]+)\/role$/,
  adminOnly(({ match, body }) => {
    const u = users.find((x) => x.id === match[1]);
    if (u) u.role = body.role;
    return { ok: true };
  }),
);
route(
  'POST',
  /^\/api\/admin\/users\/([^/]+)\/reset-password$/,
  adminOnly(() => ({
    url: 'http://localhost:5173/invite/reset-demo',
    expiresAt: new Date(Date.now() + DAY).toISOString(),
  })),
);
route(
  'DELETE',
  /^\/api\/admin\/users\/([^/]+)\/identities\/([^/]+)$/,
  adminOnly(
    ({ match }) => (
      (identities[match[1]] = (identities[match[1]] ?? []).filter((i) => i.id !== match[2])),
      { ok: true }
    ),
  ),
);
route(
  'POST',
  '/api/admin/invitations',
  adminOpen(({ body, res }) => {
    if (body.role === 'admin' && unlockSeconds() <= 0) return lockedError(res);
    const inv = {
      id: randomUUID(),
      kind: 'invite',
      role: body.role ?? 'user',
      note: body.note ?? null,
      targetUserName: null,
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + (body.ttlHours ?? 72) * 3600_000).toISOString(),
    };
    invitations.unshift(inv);
    return {
      url: `http://localhost:5173/invite/demo-${inv.id.slice(0, 8)}`,
      expiresAt: inv.expiresAt,
    };
  }),
);
route(
  'GET',
  '/api/admin/invitations',
  adminOpen(() => ({ invitations })),
);
route(
  'DELETE',
  /^\/api\/admin\/invitations\/([^/]+)$/,
  adminOpen(
    ({ match }) => ((invitations = invitations.filter((i) => i.id !== match[1])), { ok: true }),
  ),
);
route(
  'GET',
  '/api/admin/logs',
  adminOnly(() => ({ logs, nextBefore: null })),
);
route(
  'GET',
  '/api/admin/audit',
  adminOnly(() => ({
    entries: [
      {
        id: 1,
        createdAt: nowIso(),
        actorId: 'u-admin',
        actorName: 'Alex Martin',
        action: 'invitation_created',
        targetUserId: null,
        targetUserName: null,
        detail: { role: 'user' },
        ip: '203.0.113.10',
      },
    ],
    nextBefore: null,
  })),
);
route(
  'POST',
  '/api/admin/refresh',
  adminOnly(() => {
    refreshToken = randomUUID();
    return { ok: true };
  }),
);
// Version Android nécessaire ; la release publiée est la 1.2.0.
let androidMinimum = null;
route('GET', '/api/app/android/minimum', () => ({ version: androidMinimum }));
route(
  'GET',
  '/api/admin/android-minimum',
  adminOnly(() => ({ version: androidMinimum, published: '1.2.0' })),
);
route(
  'PUT',
  '/api/admin/android-minimum',
  adminOnly(({ body, res }) => {
    if (body.version && body.version.localeCompare('1.2.0', 'en', { numeric: true }) > 0) {
      return err(
        res,
        409,
        'android_unpublished',
        `La version ${body.version} n’est pas publiée : la dernière est la 1.2.0.`,
      );
    }
    androidMinimum = body.version;
    return { ok: true };
  }),
);
route(
  'GET',
  '/api/admin/sync-status',
  adminOnly(() => ({
    sync: [
      {
        userId: 'u-admin',
        userName: 'Alex Martin',
        kind: 'ecoledirecte',
        lastSyncAt: nowIso(),
        lastStatus: 'ok',
        lastError: null,
      },
      {
        userId: 'u-sam',
        userName: 'Sam Bernard',
        kind: 'gmail',
        lastSyncAt: nowIso(),
        lastStatus: 'error',
        lastError: 'token_revoked',
      },
    ],
  })),
);

// Version publiée (release GitHub) : absente par défaut.
const release = flag('MOCK_RELEASE', '0')
  ? {
      tag: 'v1.2.0',
      version: '1.2.0',
      title: 'Les révisions trouvent leur place dans l’agenda',
      notes:
        '## Nouveautés\n\n- **Plans de révision** : répartissez vos séances avant un contrôle.\n- Envoyez des messages École Directe et répondez-y.\n\n## Améliorations\n\n- Le temps de trajet est pris en compte quand le lieu change.\n\n**Full Changelog**: https://example.test/compare/v1.1.0...v1.2.0',
      publishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
      commits: [
        'Afficher le résumé de l’année dans le Profil et corriger ses informations',
        'Envoyer des messages École Directe et y répondre',
        'Proposer un objectif par séance de révision avec l’IA reliée',
        'Signaler les contrôles Pronote annoncés dans l’emploi du temps',
        'Offer to adapt a revision plan when its test moves',
        'Keep revision sessions and Google Calendar in step',
        'Add revision plans before a test',
        'Prévoir un temps de trajet dans l’Agenda quand le lieu change',
      ].map((title, i) => ({ sha: `sha-${i}`, title })),
    }
  : null;
const releaseSeen = new Map();
route(
  'GET',
  '/api/app/release',
  needUser(({ user }) => ({
    release,
    unread: release !== null && releaseSeen.get(user.id) !== release.tag,
  })),
);
route(
  'POST',
  '/api/app/release/seen',
  needUser(({ user, body }) => {
    releaseSeen.set(user.id, body.tag);
    return { ok: true };
  }),
);

// Annonces
route(
  'GET',
  '/api/announcements',
  needUser(({ user }) => {
    const visible = announcements
      .filter((a) => announcementStatus(a) === 'active')
      .sort(byLevelThenDate);
    return {
      unread: visible
        .filter((a) => !announcementReads.get(a.id)?.has(user.id))
        .map(publicAnnouncement),
      urgent: visible.filter((a) => a.level === 'urgent').map(publicAnnouncement),
    };
  }),
);
route(
  'POST',
  /^\/api\/announcements\/([^/]+)\/read$/,
  needUser(({ user, match, res }) => {
    const a = announcements.find((x) => x.id === match[1]);
    if (!a || announcementStatus(a) !== 'active')
      return err(res, 404, 'not_found', 'Annonce introuvable');
    if (!announcementReads.has(a.id)) announcementReads.set(a.id, new Set());
    announcementReads.get(a.id).add(user.id);
    return { ok: true };
  }),
);
const STATUS_RANK = { active: 0, expired: 1, inactive: 2 };
route(
  'GET',
  '/api/admin/announcements',
  adminOnly(({ query, res }) => {
    const level = query.get('level');
    if (level && !(level in LEVEL_RANK))
      return err(res, 400, 'validation_error', 'Données invalides');
    return {
      announcements: announcements
        .filter((a) => !level || a.level === level)
        .map((a) => ({
          ...publicAnnouncement(a),
          active: a.active,
          status: announcementStatus(a),
          createdByName: users.find((u) => u.id === a.createdBy)?.displayName ?? null,
          readCount: announcementReads.get(a.id)?.size ?? 0,
        }))
        .sort(
          (a, b) =>
            STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
            LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
            b.createdAt.localeCompare(a.createdAt),
        ),
      userCount: users.filter((u) => u.active).length,
    };
  }),
);
const announcementError = (res, body) => {
  if (body.level !== undefined && !(body.level in LEVEL_RANK))
    return err(res, 400, 'validation_error', 'Données invalides');
  if (body.expiresAt && body.expiresAt <= nowIso())
    return err(res, 400, 'expires_in_past', 'La date d’expiration est déjà passée');
  return null;
};
route(
  'POST',
  '/api/admin/announcements',
  adminOnly(({ body, res, user }) => {
    if (announcementError(res, body)) return;
    const a = announcement(randomUUID(), body.level ?? 'info', body.title, body.message, 0, {
      expiresAt: body.expiresAt ?? null,
      active: body.active ?? true,
      createdBy: user.id,
    });
    announcements.unshift(a);
    return send(res, 201, { id: a.id });
  }),
);
route(
  'PATCH',
  /^\/api\/admin\/announcements\/([^/]+)$/,
  adminOnly(({ body, match, res }) => {
    const a = announcements.find((x) => x.id === match[1]);
    if (!a) return err(res, 404, 'not_found', 'Annonce introuvable');
    if (announcementError(res, body)) return;
    for (const k of ['title', 'message', 'level', 'expiresAt', 'active'])
      if (body[k] !== undefined) a[k] = body[k];
    a.updatedAt = nowIso();
    return { ok: true };
  }),
);
route(
  'DELETE',
  /^\/api\/admin\/announcements\/([^/]+)$/,
  adminOnly(({ match }) => {
    announcements = announcements.filter((a) => a.id !== match[1]);
    announcementReads.delete(match[1]);
    return { ok: true };
  }),
);

// Pronote : rattachement (les données reprennent les routes École Directe, voir le relais plus bas)
function pronoteStatus() {
  const p = current.pronote;
  return {
    linked: p.linked,
    url: p.linked ? 'https://0000000a.index-education.net/pronote' : null,
    kind: p.linked ? (p.kind ?? 'student') : null,
    username: p.linked ? (p.username ?? 'camille.martin') : null,
    qr: p.linked && p.qr === true,
    displayName: p.linked ? 'MARTIN Camille' : null,
    students: p.linked ? [students[0]] : [],
    selectedStudentId: p.linked ? 1201 : null,
    needsReauth: p.needsReauth,
    passwordSaved: false,
    lastSyncAt: p.linked ? new Date(Date.now() - 300_000).toISOString() : null,
    lastStatus: p.linked ? 'ok' : null,
    lastError: null,
  };
}
const pronoteGuard = (handler) =>
  needUser((ctx) =>
    PRONOTE ? handler(ctx) : err(ctx.res, 404, 'pronote_disabled', 'Pronote est désactivé'),
  );
route(
  'GET',
  '/api/pronote/status',
  pronoteGuard(() => pronoteStatus()),
);
route(
  'POST',
  '/api/pronote/link',
  pronoteGuard(async ({ body, res }) => {
    await new Promise((r) => setTimeout(r, 600));
    if (!/^(https:\/\/)?[a-z0-9.-]+\.[a-z]{2,}/i.test(String(body.url ?? '')))
      return err(res, 400, 'validation_error', 'Adresse Pronote invalide');
    if (!/^(https:\/\/)?([a-z0-9-]+\.)*index-education\.net(\/|$)/i.test(String(body.url)))
      return err(
        res,
        400,
        'pronote_host_not_allowed',
        'Cette adresse n’est pas celle d’un espace Pronote accepté par cette instance (espaces en index‑education.net). Si votre établissement héberge Pronote lui-même, demandez à l’administrateur de l’ajouter.',
      );
    if (body.identifiant === 'faux')
      return err(res, 401, 'invalid_credentials', 'Identifiants Pronote invalides');
    if (body.identifiant === 'pin')
      return err(
        res,
        409,
        'pronote_double_auth',
        'Ce compte Pronote demande une double authentification (code PIN ou appareil à enregistrer), que Panel ne prend pas encore en charge.',
      );
    current.pronote.linked = true;
    current.pronote.needsReauth = false;
    current.pronote.kind = body.kind === 'parent' ? 'parent' : 'student';
    current.pronote.username = String(body.identifiant);
    current.pronote.qr = false;
    return { status: 'ok' };
  }),
);
// QR code de l'application mobile : le code 1234 est accepté, tout autre est refusé.
route(
  'POST',
  '/api/pronote/link/qr',
  pronoteGuard(async ({ body, res }) => {
    await new Promise((r) => setTimeout(r, 600));
    if (body.pin !== '1234')
      return err(
        res,
        400,
        'pronote_qr_refused',
        'Pronote refuse ce QR code : vérifiez le code à 4 chiffres, ou générez un nouveau QR code (il n’est valable que quelques minutes).',
      );
    Object.assign(current.pronote, { linked: true, needsReauth: false, qr: true });
    return { status: 'ok' };
  }),
);
route(
  'DELETE',
  '/api/pronote',
  pronoteGuard(() => ((current.pronote.linked = false), { ok: true })),
);
route(
  'PUT',
  '/api/pronote/student',
  pronoteGuard(() => ({ ok: true })),
);
/** Actions propres à la messagerie d'École Directe, refusées par l'API pour Pronote. */
const PRONOTE_UNSUPPORTED =
  /^\/api\/pronote\/(messages\/(unread|archive|unarchive|delete|move|send)|folders)/;

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  // Données Pronote : relayées vers les routes École Directe (mêmes données, garde Pronote).
  let pronote = false;
  const pronoteOwn = [
    '/api/pronote/status',
    '/api/pronote/link',
    '/api/pronote/link/qr',
    '/api/pronote',
    '/api/pronote/student',
  ];
  if (url.pathname.startsWith('/api/pronote/') && !pronoteOwn.includes(url.pathname)) {
    if (req.method !== 'GET' && PRONOTE_UNSUPPORTED.test(url.pathname))
      return send(res, 400, {
        error: {
          code: 'pronote_unsupported',
          message: 'Cette action n’est pas disponible avec Pronote.',
        },
      });
    if (url.pathname === '/api/pronote/timeline') return send(res, 200, { timeline: [] });
    pronote = true;
    url.pathname = url.pathname.replace('/api/pronote/', '/api/ecoledirecte/');
  }
  const body = req.method === 'GET' ? {} : await readBody(req);
  // Comme lib/app-refresh.ts de l'API : chaque réponse dit au client s'il doit recharger la page.
  res.setHeader('X-Panel-Refresh-Token', refreshToken);
  const known = req.headers['x-panel-refresh-token'];
  if (known && known !== refreshToken) res.setHeader('X-Panel-Need-Refresh', '1');
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match =
      typeof r.pattern === 'string'
        ? r.pattern === url.pathname
          ? [url.pathname]
          : null
        : r.pattern.exec(url.pathname);
    if (!match) continue;
    try {
      const user = sessionUser(req);
      current = userStates[user?.id] ?? userStates['u-admin'];
      const out = await r.handler({
        req,
        res,
        body,
        match,
        query: url.searchParams,
        user,
        pronote,
      });
      if (!res.headersSent && out !== undefined) send(res, 200, out);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) err(res, 500, 'internal_error', 'Erreur interne');
    }
    return;
  }
  console.warn(`[mock] route inconnue : ${req.method} ${url.pathname}`);
  err(res, 404, 'not_found', 'Introuvable');
}).listen(PORT, () => console.info(`API factice sur http://localhost:${PORT}`));
