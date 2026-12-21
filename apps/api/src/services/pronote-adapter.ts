/**
 * Conversion des données Pronote (objets de pawnote) au format des réponses École Directe attendu par
 * l'interface d'Ecole Directe Plus (voir packages/shared/src/ed-raw.ts). Fonctions pures.
 *
 * Les dates de pawnote sont construites en heure locale de l'environnement (`new Date(a, m, j, h, mn)`) :
 * elles sont relues avec les accesseurs locaux, ce qui rend l'heure affichée par Pronote quel que soit le
 * fuseau du Worker.
 *
 * Pronote identifie ses objets par des chaînes ; l'interface d'EDP attend des nombres : `numericId` en
 * dérive un identifiant stable, retrouvé côté serveur en recalculant celui des objets relus.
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

/** Code matière (Pronote n'en a pas) : nom en capitales sans accents ni ponctuation. */
export function subjectCode(name: string): string {
  const code = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 16);
  return code || 'MATIERE';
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

// --- Fichiers ------------------------------------------------------------------------------------------

/** Type de fichier (format École Directe) des pièces jointes Pronote, téléchargées par /api/pronote/files. */
export const PRONOTE_FILE_TYPE = 'FICHIER_CDT';

/**
 * Identifiant d'une pièce jointe : `d` (devoir) ou `s` (contenu de séance), date, objet et rang. Il suffit
 * à relire l'objet pour obtenir l'adresse du fichier, propre à chaque session Pronote.
 */
export function pronoteFileId(
  source: 'd' | 's',
  date: Date,
  ownerId: string,
  index: number,
): string {
  return `${source}.${pronoteIsoDate(date).replace(/-/g, '')}.${numericId(ownerId)}.${index}`;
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
  ownerId: string,
  files: PronoteAttachment[],
): Raw[] {
  return files
    .map((a, index) => ({ a, index }))
    .filter(({ a }) => isFile(a))
    .map(({ a, index }) => ({
      id: pronoteFileId(source, date, ownerId, index),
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

/** Devoirs à venir, groupés par date (format de `cahierdetexte.awp`). */
export function toEdHomeworkList(assignments: PronoteAssignment[]): Record<string, Raw[]> {
  const out: Record<string, Raw[]> = {};
  for (const a of [...assignments].sort((x, y) => x.deadline.getTime() - y.deadline.getTime())) {
    (out[pronoteIsoDate(a.deadline)] ??= []).push({
      matiere: a.subject.name,
      codeMatiere: subjectCode(a.subject.name),
      aFaire: true,
      idDevoir: numericId(a.id),
      donneLe: '',
      effectue: a.done,
      interrogation: false,
      rendreEnLigne: a.return.kind === 2,
    });
  }
  return out;
}

function lessonHtml(r: PronoteLessonResource): string {
  const parts = r.contents.map((c) => {
    const title = c.title ? `<p><strong>${escapeHtml(c.title)}</strong></p>` : '';
    return withLinks(title + (c.description ?? ''), c.files);
  });
  return parts.join('');
}

function lessonFiles(r: PronoteLessonResource): Raw[] {
  return r.contents.flatMap((c, ci) => documents('s', r.startDate, `${r.id}:${ci}`, c.files));
}

/** Détail d'un jour du cahier de textes : devoirs pour ce jour et contenus des séances de ce jour. */
export function toEdHomeworkDay(
  date: string,
  assignments: PronoteAssignment[],
  lessons: PronoteLessonResource[],
): Raw {
  const dayLessons = lessons.filter((r) => pronoteIsoDate(r.startDate) === date);
  const matieres: Raw[] = assignments
    .filter((a) => pronoteIsoDate(a.deadline) === date)
    .map((a) => {
      const id = numericId(a.id);
      const lesson = a.resourceID ? lessons.find((r) => r.id === a.resourceID) : undefined;
      return {
        id,
        matiere: a.subject.name,
        codeMatiere: subjectCode(a.subject.name),
        nomProf: lesson?.teachers.join(', ') ?? '',
        interrogation: false,
        aFaire: {
          idDevoir: id,
          contenu: b64(withLinks(a.description, a.attachments)),
          rendreEnLigne: a.return.kind === 2,
          donneLe: lesson ? pronoteIsoDate(lesson.startDate) : '',
          effectue: a.done,
          documents: documents('d', a.deadline, a.id, a.attachments),
          contenuDeSeance: { contenu: '', documents: [] },
        },
      };
    });
  for (const r of dayLessons) {
    if (r.contents.length === 0) continue;
    const id = numericId(r.id);
    matieres.push({
      id,
      matiere: r.subject.name,
      codeMatiere: subjectCode(r.subject.name),
      nomProf: r.teachers.join(', '),
      interrogation: false,
      contenuDeSeance: { idDevoir: id, contenu: b64(lessonHtml(r)), documents: lessonFiles(r) },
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
        id: numericId(`${period.id}:${g.id}`),
        devoir: g.comment || g.subject.name,
        codePeriode: code,
        codeMatiere: sc,
        codeSousMatiere: '',
        libelleMatiere: g.subject.name,
        typeDevoir: '',
        enLettre: false,
        commentaire: g.commentaireSurNote ?? '',
        uncSujet: '',
        uncCorrige: '',
        coef: frNumber(g.coefficient),
        noteSur: gradeText(g.outOf),
        valeur: gradeText(g.value),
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

/** Identifiant numérique d'une discussion. */
export const discussionId = (d: PronoteDiscussion) => numericId(d.participantsMessageID);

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

function discussionSummary(d: PronoteDiscussion): Raw {
  const name = d.creator ?? d.recipientName ?? '';
  return {
    id: discussionId(d),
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
  return {
    classeurs: [],
    messages: {
      received: discussions.map(discussionSummary),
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
export function toEdMessage(d: PronoteDiscussion, messages: PronoteDiscussionMessages): Raw {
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
  return { ...discussionSummary(d), read: true, content: b64(html) };
}
