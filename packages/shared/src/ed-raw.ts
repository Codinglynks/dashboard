/**
 * Réponses « brutes » d'École Directe renvoyées au frontend (interface Ecole Directe Plus).
 *
 * Le frontend reprend les composants d'Ecole Directe Plus, qui attendent les objets de l'API École
 * Directe. Le backend ne relaie donc pas une réponse entière : chaque endpoint ne garde que les champs
 * listés ici (liste blanche), pour ne transmettre au navigateur que ce que l'interface utilise.
 */

import type { EdRecipient, EdRecipientType } from './ecoledirecte';

type Raw = Record<string, unknown>;

function isObject(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Copie des seules clés autorisées d'un objet (les valeurs absentes sont omises). */
export function pickKeys(value: unknown, keys: readonly string[]): Raw {
  if (!isObject(value)) return {};
  const out: Raw = {};
  for (const k of keys) if (value[k] !== undefined) out[k] = value[k];
  return out;
}

function pickArray(value: unknown, pick: (v: unknown) => Raw): Raw[] {
  return Array.isArray(value) ? value.filter(isObject).map(pick) : [];
}

const DOCUMENT_KEYS = ['id', 'libelle', 'date', 'taille', 'type', 'signatureDemandee'] as const;
export const pickEdDocument = (v: unknown) => pickKeys(v, DOCUMENT_KEYS);

// --- Notes ------------------------------------------------------------------------------------------

const DISCIPLINE_KEYS = [
  'id',
  'codeMatiere',
  'codeSousMatiere',
  'discipline',
  'groupeMatiere',
  'sousMatiere',
  'coef',
  'effectif',
  'rang',
  'moyenne',
  'moyenneClasse',
  'moyenneMin',
  'moyenneMax',
  'idGroupeMatiere',
  'option',
] as const;

const NOTE_KEYS = [
  'id',
  'devoir',
  'codePeriode',
  'codeMatiere',
  'codeSousMatiere',
  'libelleMatiere',
  'typeDevoir',
  'enLettre',
  'commentaire',
  'uncSujet',
  'uncCorrige',
  'coef',
  'noteSur',
  'valeur',
  'nonSignificatif',
  'date',
  'dateSaisie',
  'valeurisee',
  'moyenneClasse',
  'minClasse',
  'maxClasse',
] as const;

const SKILL_KEYS = [
  'descriptif',
  'idCompetence',
  'idElemProg',
  'libelleCompetence',
  'valeur',
  'cdt',
] as const;

function pickDiscipline(v: unknown): Raw {
  const d = pickKeys(v, DISCIPLINE_KEYS);
  const raw = isObject(v) ? v : {};
  d.professeurs = pickArray(raw.professeurs, (p) => pickKeys(p, ['id', 'nom']));
  d.appreciations = pickArray(raw.appreciations, (a) => pickKeys(a, ['id', 'appreciation']));
  return d;
}

function pickPeriod(v: unknown): Raw {
  const p = pickKeys(v, [
    'idPeriode',
    'codePeriode',
    'periode',
    'annuel',
    'dateDebut',
    'dateFin',
    'examenBlanc',
    'cloture',
  ]);
  const raw = isObject(v) ? v : {};
  const ens = isObject(raw.ensembleMatieres) ? raw.ensembleMatieres : {};
  p.ensembleMatieres = {
    ...pickKeys(ens, [
      'dateCalcul',
      'moyenneGenerale',
      'moyenneClasse',
      'moyenneMin',
      'moyenneMax',
      'nomPP',
      'appreciationPP',
    ]),
    disciplines: pickArray(ens.disciplines, pickDiscipline),
  };
  return p;
}

function pickNote(v: unknown): Raw {
  const n = pickKeys(v, NOTE_KEYS);
  const raw = isObject(v) ? v : {};
  n.elementsProgramme = pickArray(raw.elementsProgramme, (s) => pickKeys(s, SKILL_KEYS));
  return n;
}

/** Réponse de `notes.awp` : périodes, notes et paramétrage d'affichage. */
export function pickEdGrades(data: unknown): Raw {
  const raw = isObject(data) ? data : {};
  return {
    periodes: pickArray(raw.periodes, pickPeriod),
    notes: pickArray(raw.notes, pickNote),
    parametrage: pickKeys(raw.parametrage, [
      'couleurEval1',
      'couleurEval2',
      'couleurEval3',
      'couleurEval4',
      'libelleEval1',
      'libelleEval2',
      'libelleEval3',
      'libelleEval4',
      'affichageMoyenne',
      'affichageMoyenneDevoir',
      'affichageNote',
      'affichageCompetence',
      'moyenneClasse',
      'moyenneMin',
      'moyenneMax',
      'moyenneRang',
      'coefficientNote',
      'moyenneCoefMatiere',
      'moyenneGenerale',
      'notePeriodeReleve',
    ]),
  };
}

// --- Cahier de texte ----------------------------------------------------------------------------------

const HOMEWORK_LIST_KEYS = [
  'matiere',
  'codeMatiere',
  'aFaire',
  'idDevoir',
  'donneLe',
  'effectue',
  'interrogation',
  'rendreEnLigne',
] as const;

/** Réponse de `cahierdetexte.awp` : devoirs à venir, regroupés par date. */
export function pickEdHomeworkList(data: unknown): Record<string, Raw[]> {
  const out: Record<string, Raw[]> = {};
  if (!isObject(data)) return out;
  for (const [date, items] of Object.entries(data)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    out[date] = pickArray(items, (i) => pickKeys(i, HOMEWORK_LIST_KEYS));
  }
  return out;
}

function pickSessionContent(v: unknown): Raw | undefined {
  if (!isObject(v)) return undefined;
  const c = pickKeys(v, ['idDevoir', 'contenu']);
  c.documents = pickArray(v.documents, pickEdDocument);
  return c;
}

/** Réponse de `cahierdetexte/{date}.awp` : détail des devoirs et contenus de séance d'un jour. */
export function pickEdHomeworkDay(data: unknown, date: string): Raw {
  const raw = isObject(data) ? data : {};
  return {
    date: typeof raw.date === 'string' ? raw.date : date,
    matieres: pickArray(raw.matieres, (m) => {
      const item = pickKeys(m, [
        'id',
        'matiere',
        'codeMatiere',
        'nomProf',
        'interrogation',
        'entityCode',
        'entityLibelle',
        'entityType',
      ]);
      const src = isObject(m) ? m : {};
      if (isObject(src.aFaire)) {
        const a = pickKeys(src.aFaire, [
          'idDevoir',
          'contenu',
          'rendreEnLigne',
          'donneLe',
          'effectue',
        ]);
        a.documents = pickArray(src.aFaire.documents, pickEdDocument);
        const session = pickSessionContent(src.aFaire.contenuDeSeance);
        a.contenuDeSeance = session ?? { contenu: '', documents: [] };
        item.aFaire = a;
      }
      const session = pickSessionContent(src.contenuDeSeance);
      if (session) item.contenuDeSeance = session;
      return item;
    }),
  };
}

// --- Emploi du temps ----------------------------------------------------------------------------------

const COURSE_KEYS = [
  'id',
  'text',
  'matiere',
  'codeMatiere',
  'typeCours',
  'start_date',
  'end_date',
  'color',
  'dispensable',
  'dispense',
  'prof',
  'salle',
  'classe',
  'groupe',
  'isFlexible',
  'isModifie',
  'isAnnule',
  'contenuDeSeance',
  'devoirAFaire',
] as const;

/** Réponse de `emploidutemps.awp` : cours au format École Directe (attendu par l'EDT d'EDP). */
export function pickEdCourses(data: unknown): Raw[] {
  return pickArray(data, (c) => pickKeys(c, COURSE_KEYS));
}

// --- Messagerie -----------------------------------------------------------------------------------------

const PERSON_KEYS = [
  'id',
  'name',
  'nom',
  'prenom',
  'civilite',
  'particule',
  'role',
  'fonctionPersonnel',
  'to_cc_cci',
  'read',
  'isPP',
] as const;

const MESSAGE_KEYS = [
  'id',
  'mtype',
  'read',
  'idDossier',
  'idClasseur',
  'transferred',
  'answered',
  'brouillon',
  'canAnswer',
  'subject',
  'date',
] as const;

function pickMessageSummary(v: unknown): Raw {
  const m = pickKeys(v, MESSAGE_KEYS);
  const raw = isObject(v) ? v : {};
  m.from = pickKeys(raw.from, PERSON_KEYS);
  m.to = pickArray(raw.to, (p) => pickKeys(p, PERSON_KEYS));
  m.files = pickArray(raw.files, pickEdDocument);
  return m;
}

/** Réponse de `messages.awp` : classeurs et messages du dossier demandé. */
export function pickEdMessages(data: unknown): Raw {
  const raw = isObject(data) ? data : {};
  const lists = isObject(raw.messages) ? raw.messages : {};
  return {
    classeurs: pickArray(raw.classeurs, (c) => pickKeys(c, ['id', 'libelle'])),
    messages: {
      received: pickArray(lists.received, pickMessageSummary),
      sent: pickArray(lists.sent, pickMessageSummary),
      archived: pickArray(lists.archived, pickMessageSummary),
      draft: pickArray(lists.draft, pickMessageSummary),
    },
  };
}

/** Réponse de `messages/{id}.awp` : message complet (contenu HTML encodé en base64). */
export function pickEdMessage(data: unknown): Raw {
  const raw = isObject(data) ? data : {};
  const m = pickMessageSummary(raw);
  m.content = typeof raw.content === 'string' ? raw.content : '';
  return m;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Contacts de `messagerie/contacts/*.awp`, tels que renvoyés (ils sont retransmis à l'envoi). */
export function edContacts(data: unknown): Raw[] {
  const raw = isObject(data) ? data : {};
  return Array.isArray(raw.contacts)
    ? raw.contacts.filter(isObject).filter((c) => Number.isInteger(c.id) && Number(c.id) > 0)
    : [];
}

/** Contact affiché dans le choix des destinataires (ni adresse, ni téléphone). */
export function toEdRecipient(contact: Raw, type: EdRecipientType): EdRecipient {
  const classes = Array.isArray(contact.classes) ? contact.classes.filter(isObject) : [];
  const role = isObject(contact.fonction) ? contact.fonction.libelle : contact.fonction;
  const subjects = [...new Set(classes.map((c) => text(c.matiere)).filter(Boolean))].join(', ');
  return {
    type,
    id: Number(contact.id),
    name:
      [contact.civilite, contact.particule, contact.nom].map(text).filter(Boolean).join(' ') ||
      text(contact.name) ||
      'Destinataire',
    detail: text(contact.matiere) || subjects || text(role) || null,
  };
}

// --- Vie scolaire, documents, timeline ------------------------------------------------------------------

const SCHOOL_LIFE_KEYS = [
  'id',
  'idEleve',
  'typeElement',
  'date',
  'displayDate',
  'libelle',
  'motif',
  'justifie',
  'justifieEd',
  'typeJustification',
  'commentaire',
  'aFaire',
  'par',
] as const;

export function pickEdSchoolLife(data: unknown): Raw {
  const raw = isObject(data) ? data : {};
  return {
    absencesRetards: pickArray(raw.absencesRetards, (i) => pickKeys(i, SCHOOL_LIFE_KEYS)),
    sanctionsEncouragements: pickArray(raw.sanctionsEncouragements, (i) =>
      pickKeys(i, SCHOOL_LIFE_KEYS),
    ),
  };
}

const ADMIN_DOCUMENT_KEYS = ['id', 'libelle', 'date', 'type', 'signatureDemandee', 'idEleve'];

export function pickEdDocuments(data: unknown): Raw {
  const raw = isObject(data) ? data : {};
  const out: Raw = {};
  for (const k of ['administratifs', 'notes', 'viescolaire', 'entreprises', 'factures']) {
    out[k] = pickArray(raw[k], (d) => pickKeys(d, ADMIN_DOCUMENT_KEYS));
  }
  return out;
}

export function pickEdTimeline(data: unknown): Raw[] {
  return pickArray(data, (e) =>
    pickKeys(e, ['date', 'typeElement', 'idElement', 'titre', 'soustitre', 'contenu']),
  );
}

/** Année scolaire en cours (« 2026-2027 » à partir de septembre), comme getCurrentSchoolYear d'EDP. */
export function currentSchoolYear(now = new Date()): string {
  const y = now.getUTCFullYear();
  return now.getUTCMonth() >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
