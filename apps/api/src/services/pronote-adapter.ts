/**
 * Conversion des données Pronote (objets de pawnote) au format des réponses École Directe attendu par
 * l'interface d'Ecole Directe Plus (voir packages/shared/src/ed-raw.ts). Fonctions pures.
 *
 * Les dates de pawnote sont construites en heure locale de l'environnement (`new Date(a, m, j, h, mn)`) :
 * elles sont relues avec les accesseurs locaux, ce qui rend l'heure affichée par Pronote quel que soit le
 * fuseau du Worker.
 *
 * Pronote identifie ses objets par des chaînes ; l'interface d'EDP attend des nombres. Ces chaînes ne valent
 * que pour la session qui les a données : les identifiants exposés (devoirs, séances, notes, discussions)
 * sont dérivés de champs stables (date, matière, contenu) avec `stableIds`, et retrouvés côté serveur en
 * recalculant ceux des objets relus.
 */
import type {
  PronoteAssignment,
  PronoteAttachment,
  PronoteDiscussion,
  PronoteDiscussionMessages,
  PronoteGradesOverview,
  PronoteGradeValue,
  PronoteLesson,
  PronoteLessonResource,
  PronoteNotebook,
  PronotePeriod,
} from '../integrations/pronote';

type Raw = Record<string, unknown>;

const pad = (n: number) => String(n).padStart(2, '0');

/** Date locale AAAA-MM-JJ. */
export function pronoteIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Date et heure au format École Directe (« AAAA-MM-JJ HH:MM »). */
function edDateTime(d: Date, seconds = false): string {
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pronoteIsoDate(d)} ${seconds ? `${time}:${pad(d.getSeconds())}` : time}`;
}

/** Date locale (minuit) d'une date AAAA-MM-JJ, dans la convention de pawnote. */
export function localDate(iso: string, endOfDay = false): Date {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  return endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d);
}

/** Identifiant numérique stable (FNV-1a 32 bits, ramené à un entier positif non nul). */
export function numericId(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 2_147_483_646) + 1;
}

/**
 * Identifiants numériques d'une liste d'objets, dérivés d'une clé stable. Des objets de même clé (devoirs
 * identiques…) sont départagés par leur rang dans la liste.
 */
export function stableIds<T>(items: readonly T[], key: (item: T) => string): Map<T, number> {
  const seen = new Map<string, number>();
  const ids = new Map<T, number>();
  for (const item of items) {
    const k = key(item);
    const rank = seen.get(k) ?? 0;
    seen.set(k, rank + 1);
    ids.set(item, numericId(rank ? `${k}#${rank}` : k));
  }
  return ids;
}

/**
 * Code matière (Pronote n'en a pas) : nom en capitales sans accents ni ponctuation. Un nom long est coupé et
 * suivi d'une empreinte du nom complet, pour que deux matières proches ne soient pas confondues.
 */
export function subjectCode(name: string): string {
  const code = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
  if (!code) return 'MATIERE';
  if (code.length <= 16) return code;
  return `${code.slice(0, 11)}${numericId(code).toString(36).toUpperCase().padStart(6, '0').slice(-5)}`;
}

function b64(html: string): string {
  const bytes = new TextEncoder().encode(html);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

/** Nombre au format français d'École Directe (« 15,5 »). */
function frNumber(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

// Genres de note de Pronote (GradeKind de pawnote).
const GRADE_LABELS: Record<number, string> = {
  1: 'Abs',
  2: 'Disp',
  3: 'NE',
  4: 'Inap',
  5: 'NR',
  6: 'Abs',
  7: 'NR',
  8: 'Félicitations',
};

function gradeText(v: PronoteGradeValue | undefined): string {
  if (!v || v.kind === -1) return '';
  if (v.kind === 0) return frNumber(v.points);
  return GRADE_LABELS[v.kind] ?? '';
}

/** « Absent zéro » et « Non rendu zéro » : comptés 0 dans la moyenne, comme dans Pronote. */
const ZERO_LABELS: Record<number, string> = { 6: 'Absent', 7: 'Non rendu' };

/** Valeur d'une note de devoir : un zéro compté reste un nombre, pour le calcul des moyennes d'EDP. */
function gradeValue(v: PronoteGradeValue): string {
  return v.kind in ZERO_LABELS ? '0' : gradeText(v);
}

// --- Fichiers ------------------------------------------------------------------------------------------

/** Type de fichier (format École Directe) des pièces jointes Pronote, téléchargées par /api/pronote/files. */
export const PRONOTE_FILE_TYPE = 'FICHIER_CDT';

/**
 * Identifiant d'une pièce jointe : `d` (devoir) ou `s` (contenu de séance), date, objet et rang. Il suffit
 * à relire l'objet pour obtenir l'adresse du fichier, propre à chaque session Pronote.
 */
export function pronoteFileId(source: 'd' | 's', date: Date, owner: number, index: number): string {
  return `${source}.${pronoteIsoDate(date).replace(/-/g, '')}.${owner}.${index}`;
}

export function parsePronoteFileId(
  id: string,
): { source: 'd' | 's'; date: string; owner: number; index: number } | null {
  const m = /^([ds])\.(\d{4})(\d{2})(\d{2})\.(\d{1,10})\.(\d{1,3})$/.exec(id);
  if (!m) return null;
  return {
    source: m[1] as 'd' | 's',
    date: `${m[2]}-${m[3]}-${m[4]}`,
    owner: Number(m[5]),
    index: Number(m[6]),
  };
}

const isFile = (a: PronoteAttachment) => a.kind === 1;

function documents(
  source: 'd' | 's',
  date: Date,
  owner: number,
  files: PronoteAttachment[],
): Raw[] {
  return files
    .map((a, index) => ({ a, index }))
    .filter(({ a }) => isFile(a))
    .map(({ a, index }) => ({
      id: pronoteFileId(source, date, owner, index),
      libelle: a.name || 'fichier',
      date: pronoteIsoDate(date),
      taille: 0,
      type: PRONOTE_FILE_TYPE,
    }));
}

/** Liens (pièces jointes « lien ») ajoutés à la fin du contenu, comme dans Pronote. */
function withLinks(html: string, files: PronoteAttachment[]): string {
  const links = files
    .filter((a) => !isFile(a) && /^https?:\/\//i.test(a.url))
    .map(
      (a) =>
        `<p><a href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.name || a.url)}</a></p>`,
    );
  return html + links.join('');
}

// --- Cahier de textes ------------------------------------------------------------------------------------

/** Identifiants des devoirs (`idDevoir`) : date à rendre, matière et énoncé. */
export const assignmentIds = (assignments: readonly PronoteAssignment[]) =>
  stableIds(
    assignments,
    (a) => `devoir:${pronoteIsoDate(a.deadline)}:${a.subject.name}:${a.description}`,
  );

/** Identifiants des séances (contenus du cahier de textes) : début et matière. */
export const lessonResourceIds = (lessons: readonly PronoteLessonResource[]) =>
  stableIds(lessons, (r) => `seance:${edDateTime(r.startDate)}:${r.subject.name}`);

/** Propriétaire des pièces jointes du contenu `index` d'une séance. */
export const lessonContentOwner = (lessonId: number, index: number) =>
  numericId(`${lessonId}:${index}`);

/** Les évaluations sans devoir ont des identifiants à part : ils ne sont jamais cherchés dans Pronote. */
const EVALUATION_IDS = 2 ** 32;
export const isEvaluationId = (id: number) => id > EVALUATION_IDS;

/** Énoncé qui parle lui-même d'un contrôle, quand une matière a plusieurs devoirs ce jour-là. */
const EXAM_WORDS = /contr[ôo]le|[ée]valuation|interro|\bDS\b|\btest\b/i;

interface Evaluation {
  id: number;
  date: string;
  subject: string;
  /** Cours de cette matière qui annoncent une évaluation ce jour-là. */
  lessons: PronoteLesson[];
}

/**
 * Évaluations annoncées dans l'emploi du temps. Pronote ne les signale pas dans le cahier de textes : le devoir de la
 * même matière pour ce jour devient le contrôle ; sans devoir, l'évaluation est affichée comme un contrôle.
 */
function matchEvaluations(
  assignments: PronoteAssignment[],
  lessons: PronoteLesson[],
): { exams: Set<PronoteAssignment>; alone: Evaluation[] } {
  const exams = new Set<PronoteAssignment>();
  const alone = new Map<string, Evaluation>();
  for (const lesson of lessons) {
    const subject = lesson.subject?.name;
    if (!lesson.test || lesson.canceled || !subject) continue;
    const date = pronoteIsoDate(lesson.startDate);
    const same = assignments.filter(
      (a) => a.subject.name === subject && pronoteIsoDate(a.deadline) === date,
    );
    const exam = same.find((a) => EXAM_WORDS.test(a.description)) ?? same[0];
    if (exam) {
      exams.add(exam);
      continue;
    }
    const key = `evaluation:${date}:${subject}`;
    const known = alone.get(key);
    if (known) known.lessons.push(lesson);
    else alone.set(key, { id: EVALUATION_IDS + numericId(key), date, subject, lessons: [lesson] });
  }
  return { exams, alone: [...alone.values()] };
}

function evaluationHtml({ lessons }: Evaluation): string {
  const times = lessons.map((l) => {
    const [start, end] = [l.startDate, l.endDate].map((d) => edDateTime(d).slice(11));
    const room = l.classrooms.length ? `, salle ${escapeHtml(l.classrooms.join(', '))}` : '';
    return `de ${start} à ${end}${room}`;
  });
  return `<p>Évaluation ${times.join(' et ')}.</p>`;
}

/** Devoirs à venir, groupés par date (format de `cahierdetexte.awp`). `lessons` : cours, pour leurs évaluations. */
export function toEdHomeworkList(
  assignments: PronoteAssignment[],
  lessons: PronoteLesson[] = [],
): Record<string, Raw[]> {
  const out: Record<string, Raw[]> = {};
  const ids = assignmentIds(assignments);
  const { exams, alone } = matchEvaluations(assignments, lessons);
  for (const a of [...assignments].sort((x, y) => x.deadline.getTime() - y.deadline.getTime())) {
    (out[pronoteIsoDate(a.deadline)] ??= []).push({
      matiere: a.subject.name,
      codeMatiere: subjectCode(a.subject.name),
      aFaire: true,
      idDevoir: ids.get(a),
      donneLe: '',
      effectue: a.done,
      interrogation: exams.has(a),
      rendreEnLigne: a.return.kind === 2,
    });
  }
  for (const e of alone) {
    (out[e.date] ??= []).push({
      matiere: e.subject,
      codeMatiere: subjectCode(e.subject),
      aFaire: true,
      idDevoir: e.id,
      donneLe: '',
      effectue: false,
      interrogation: true,
      rendreEnLigne: false,
    });
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function lessonHtml(r: PronoteLessonResource): string {
  const parts = r.contents.map((c) => {
    const title = c.title ? `<p><strong>${escapeHtml(c.title)}</strong></p>` : '';
    return withLinks(title + (c.description ?? ''), c.files);
  });
  return parts.join('');
}

function lessonFiles(r: PronoteLessonResource, id: number): Raw[] {
  return r.contents.flatMap((c, ci) =>
    documents('s', r.startDate, lessonContentOwner(id, ci), c.files),
  );
}

/** Détail d'un jour du cahier de textes : devoirs pour ce jour et contenus des séances de ce jour. */
export function toEdHomeworkDay(
  date: string,
  assignments: PronoteAssignment[],
  lessons: PronoteLessonResource[],
  timetable: PronoteLesson[] = [],
): { date: string; matieres: Raw[] } {
  const dayLessons = lessons.filter((r) => pronoteIsoDate(r.startDate) === date);
  const ids = assignmentIds(assignments);
  const lessonIds = lessonResourceIds(lessons);
  const { exams, alone } = matchEvaluations(assignments, timetable);
  const matieres: Raw[] = assignments
    .filter((a) => pronoteIsoDate(a.deadline) === date)
    .map((a) => {
      const id = ids.get(a) ?? 0;
      const lesson = a.resourceID ? lessons.find((r) => r.id === a.resourceID) : undefined;
      return {
        id,
        matiere: a.subject.name,
        codeMatiere: subjectCode(a.subject.name),
        nomProf: lesson?.teachers.join(', ') ?? '',
        interrogation: exams.has(a),
        aFaire: {
          idDevoir: id,
          contenu: b64(withLinks(a.description, a.attachments)),
          rendreEnLigne: a.return.kind === 2,
          donneLe: lesson ? pronoteIsoDate(lesson.startDate) : '',
          effectue: a.done,
          documents: documents('d', a.deadline, id, a.attachments),
          contenuDeSeance: { contenu: '', documents: [] },
        },
      };
    });
  for (const e of alone.filter((e) => e.date === date)) {
    matieres.push({
      id: e.id,
      matiere: e.subject,
      codeMatiere: subjectCode(e.subject),
      nomProf: [...new Set(e.lessons.flatMap((l) => l.teacherNames))].join(', '),
      interrogation: true,
      aFaire: {
        idDevoir: e.id,
        contenu: b64(evaluationHtml(e)),
        rendreEnLigne: false,
        donneLe: '',
        effectue: false,
        documents: [],
        contenuDeSeance: { contenu: '', documents: [] },
      },
    });
  }
  for (const r of dayLessons) {
    if (r.contents.length === 0) continue;
    const id = lessonIds.get(r) ?? 0;
    matieres.push({
      id,
      matiere: r.subject.name,
      codeMatiere: subjectCode(r.subject.name),
      nomProf: r.teachers.join(', '),
      interrogation: false,
      contenuDeSeance: { idDevoir: id, contenu: b64(lessonHtml(r)), documents: lessonFiles(r, id) },
    });
  }
  return { date, matieres };
}

// --- Emploi du temps ---------------------------------------------------------------------------------------

/** Cours au format de `emploidutemps.awp` (emploi du temps d'EDP). */
export function toEdCourses(lessons: PronoteLesson[]): Raw[] {
  return lessons.map((l) => {
    const subject = l.subject?.name ?? l.status ?? 'Cours';
    return {
      id: numericId(l.id),
      text: subject,
      matiere: subject,
      codeMatiere: subjectCode(subject),
      typeCours: 'COURS',
      start_date: edDateTime(l.startDate),
      end_date: edDateTime(l.endDate),
      color: l.backgroundColor ?? '',
      dispensable: false,
      dispense: l.exempted ? 1 : 0,
      prof: l.teacherNames.join(', '),
      salle: l.classrooms.join(', '),
      classe: '',
      groupe: l.groupNames.join(', '),
      isFlexible: false,
      isModifie: !l.canceled && Boolean(l.status),
      isAnnule: l.canceled,
      contenuDeSeance: Boolean(l.lessonResourceID),
      devoirAFaire: false,
    };
  });
}

// --- Notes -------------------------------------------------------------------------------------------------

export interface PronotePeriodGrades {
  period: PronotePeriod;
  overview: PronoteGradesOverview;
}

const ANNUAL = /ann[ée]e/i;

/** Code de période au format École Directe (A001, A002…). */
const periodCode = (index: number) => `A${String(index + 1).padStart(3, '0')}`;

/** Périodes et notes au format de `notes.awp`. */
export function toEdGrades(list: PronotePeriodGrades[], today = new Date()): Raw {
  const periodes: Raw[] = [];
  const notes: Raw[] = [];
  list.forEach(({ period, overview }, index) => {
    const code = periodCode(index);
    const subjects = new Map<string, { name: string; avg?: Raw }>();
    const gradeIds = stableIds(
      overview.grades,
      (g) => `note:${period.name}:${pronoteIsoDate(g.date)}:${g.subject.name}:${g.comment}`,
    );
    for (const s of overview.subjectsAverages) {
      subjects.set(subjectCode(s.subject.name), {
        name: s.subject.name,
        avg: {
          moyenne: gradeText(s.student),
          moyenneClasse: gradeText(s.class_average),
          moyenneMin: gradeText(s.min),
          moyenneMax: gradeText(s.max),
        },
      });
    }
    for (const g of overview.grades) {
      const sc = subjectCode(g.subject.name);
      if (!subjects.has(sc)) subjects.set(sc, { name: g.subject.name });
      const date = pronoteIsoDate(g.date);
      notes.push({
        id: gradeIds.get(g),
        devoir: g.comment || g.subject.name,
        codePeriode: code,
        codeMatiere: sc,
        codeSousMatiere: '',
        libelleMatiere: g.subject.name,
        typeDevoir: '',
        enLettre: false,
        commentaire: g.commentaireSurNote || (ZERO_LABELS[g.value.kind] ?? ''),
        uncSujet: '',
        uncCorrige: '',
        coef: frNumber(g.coefficient),
        noteSur: gradeText(g.outOf),
        valeur: gradeValue(g.value),
        nonSignificatif: g.isOptional || g.isBonus,
        date,
        dateSaisie: date,
        valeurisee: false,
        moyenneClasse: gradeText(g.average),
        minClasse: gradeText(g.min),
        maxClasse: gradeText(g.max),
        elementsProgramme: [],
      });
    }
    periodes.push({
      idPeriode: code,
      codePeriode: code,
      periode: period.name,
      annuel: ANNUAL.test(period.name),
      dateDebut: pronoteIsoDate(period.startDate),
      dateFin: pronoteIsoDate(period.endDate),
      examenBlanc: false,
      cloture: period.endDate < today,
      ensembleMatieres: {
        dateCalcul: '',
        moyenneGenerale: gradeText(overview.overallAverage),
        moyenneClasse: gradeText(overview.classAverage),
        moyenneMin: '',
        moyenneMax: '',
        nomPP: '',
        appreciationPP: '',
        disciplines: [...subjects.entries()].map(([sc, s]) => ({
          id: numericId(sc),
          codeMatiere: sc,
          codeSousMatiere: '',
          discipline: s.name,
          groupeMatiere: false,
          sousMatiere: false,
          coef: 1,
          effectif: '',
          rang: '',
          moyenne: '',
          moyenneClasse: '',
          moyenneMin: '',
          moyenneMax: '',
          ...s.avg,
          professeurs: [],
          appreciations: [],
        })),
      },
    });
  });
  return {
    periodes,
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

// --- Vie scolaire ------------------------------------------------------------------------------------------

const FR_DAY = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Date en toutes lettres (« lundi 6 octobre 2026 ») d'une date locale de pawnote. */
function displayDate(d: Date): string {
  return FR_DAY.format(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

function duration(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

export function toEdSchoolLife(notebook: PronoteNotebook): Raw {
  const absences = notebook.absences.map((a) => ({
    id: numericId(a.id),
    typeElement: 'Absence',
    date: pronoteIsoDate(a.startDate),
    displayDate: displayDate(a.startDate),
    libelle:
      a.daysMissed > 0
        ? duration(a.daysMissed, 'jour', 'jours')
        : duration(a.hoursMissed, 'heure', 'heures'),
    motif: a.reason ?? '',
    justifie: a.justified,
    commentaire: '',
    par: '',
  }));
  const delays = notebook.delays.map((d) => ({
    id: numericId(d.id),
    typeElement: 'Retard',
    date: pronoteIsoDate(d.date),
    displayDate: displayDate(d.date),
    libelle: duration(d.minutes, 'minute', 'minutes'),
    motif: d.reason ?? d.justification ?? '',
    justifie: d.justified,
    commentaire: '',
    par: '',
  }));
  const punishments = notebook.punishments.map((p) => ({
    id: numericId(p.id),
    typeElement: 'Punition',
    date: pronoteIsoDate(p.dateGiven),
    displayDate: displayDate(p.dateGiven),
    libelle: p.title,
    motif: p.reasons.join(', '),
    justifie: false,
    commentaire: p.circumstances,
    aFaire: p.workToDo,
    par: p.giver,
  }));
  const encouragements = notebook.observations
    .filter((o) => o.kind === 2)
    .map((o) => ({
      id: numericId(o.id),
      typeElement: 'Encouragement',
      date: pronoteIsoDate(o.date),
      displayDate: displayDate(o.date),
      libelle: o.name,
      motif: o.reason ?? '',
      justifie: false,
      commentaire: '',
      par: o.subject?.name ?? '',
    }));
  const byDate = (a: Raw, b: Raw) => String(b.date).localeCompare(String(a.date));
  return {
    absencesRetards: [...absences, ...delays].sort(byDate),
    sanctionsEncouragements: [...punishments, ...encouragements].sort(byDate),
  };
}

// --- Messagerie --------------------------------------------------------------------------------------------

/**
 * Identifiants des discussions : auteur et objet, départagés par ancienneté (une nouvelle discussion de
 * même objet ne change pas l'identifiant des précédentes).
 */
export function discussionIds(
  discussions: readonly PronoteDiscussion[],
): Map<PronoteDiscussion, number> {
  const oldestFirst = [...discussions].sort((a, b) => a.date.getTime() - b.date.getTime());
  return stableIds(
    oldestFirst,
    (d) => `discussion:${d.creator ?? d.recipientName ?? ''}:${d.subject}`,
  );
}

function person(name: string): Raw {
  return {
    id: numericId(name),
    name,
    nom: name,
    prenom: '',
    civilite: '',
    particule: '',
    role: 'P',
  };
}

function discussionSummary(d: PronoteDiscussion, id: number): Raw {
  const name = d.creator ?? d.recipientName ?? '';
  return {
    id,
    mtype: 'received',
    read: d.numberOfMessagesUnread === 0,
    idDossier: 0,
    idClasseur: 0,
    transferred: false,
    answered: false,
    brouillon: false,
    canAnswer: false,
    subject: d.subject,
    date: edDateTime(d.date, true),
    from: person(name),
    to: [],
    files: [],
  };
}

/** Discussions Pronote présentées comme des messages reçus (format de `messages.awp`). */
export function toEdMessages(discussions: PronoteDiscussion[]): Raw {
  const ids = discussionIds(discussions);
  return {
    classeurs: [],
    messages: {
      received: discussions.map((d) => discussionSummary(d, ids.get(d) ?? 0)),
      sent: [],
      archived: [],
      draft: [],
    },
  };
}

/** Contenu d'un message : HTML tel quel (assaini par le navigateur), texte brut échappé. */
function messageHtml(content: string): string {
  if (/<[a-z][^>]*>/i.test(content)) return content;
  return `<p>${escapeHtml(content).replace(/\r?\n/g, '<br>')}</p>`;
}

/** Une discussion et tous ses messages, du plus ancien au plus récent (format de `messages/{id}.awp`). */
export function toEdMessage(
  d: PronoteDiscussion,
  id: number,
  messages: PronoteDiscussionMessages,
): Raw {
  const html = [...messages.sents]
    .sort((a, b) => a.creationDate.getTime() - b.creationDate.getTime())
    .map((m) => {
      const author = m.author?.name ?? 'Moi';
      const when = FR_DAY.format(
        new Date(
          Date.UTC(
            m.creationDate.getFullYear(),
            m.creationDate.getMonth(),
            m.creationDate.getDate(),
          ),
        ),
      );
      return `<p><strong>${escapeHtml(author)}</strong>, ${escapeHtml(when)}</p>${messageHtml(m.content)}`;
    })
    .join('<hr>');
  return { ...discussionSummary(d, id), read: true, content: b64(html) };
}
