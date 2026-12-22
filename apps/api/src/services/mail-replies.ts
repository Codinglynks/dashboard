/**
 * Mails qui attendent une réponse : règles de filtrage (en-têtes, destinataires, mots-clés), sans IA.
 * Les signaux sont calculés à la lecture du mail ; l'extrait qui sert à les calculer n'est jamais enregistré.
 */
import type { MailMeta } from '../integrations/google/gmail';

export interface ReplySignals {
  /** `none` : destinataire absent de À et CC (copie cachée, liste, alias). */
  role: 'to' | 'cc' | 'none';
  recipients: number;
  /** Liste de diffusion, envoi automatique ou expéditeur « noreply ». */
  automated: boolean;
  question: boolean;
  request: boolean;
  /** Le mail dit qu'aucune réponse n'est attendue, ou se limite à un remerciement. */
  closing: boolean;
}

/** Au-delà, un mail sans réponse n'est plus rappelé. */
export const REPLY_MAX_AGE_SEC = 30 * 86400;
const REPLY_THRESHOLD = 3;
/** Onglets de Gmail où personne n'attend de réponse. */
export const BULK_LABELS = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'];

const NO_REPLY_SENDER =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|ne[-_.]?pas[-_.]?repondre|mailer-daemon|postmaster|notifications?|newsletter)\b/i;

/** Comparés à un texte en minuscules, sans accents, aux apostrophes droites. */
const REQUEST = new RegExp(
  [
    '\\b(peux|pourrais|veux|voudrais|sais|aurais)[- ]tu\\b',
    '\\b(pouvez|pourriez|voulez|voudriez|savez|auriez)[- ]vous\\b',
    '\\btu (peux|pourrais) (me|nous)\\b',
    '\\bmerci de (me |nous |bien vouloir )*(confirmer|repondre|preciser|indiquer|dire|transmettre|envoyer|renvoyer|retourner|completer|valider|signer|rapporter)\\b',
    '\\b(dis|dites|tiens|tenez)[- ](moi|nous)\\b',
    "\\b(j'attends|nous attendons|dans l'attente de|en attente de) (ta|votre|vos|tes) (reponse|retour|confirmation)s?\\b",
    '\\brepon(ds|dez|dre)[- ](moi|nous|avant|rapidement|au plus vite|a ce (mail|message))',
    '\\b(ton|votre) (avis|accord|retour)\\b',
    '\\brsvp\\b',
    '\\b(can|could|would|will) you\\b',
    '\\bplease (reply|respond|confirm|let|send|advise|review|sign)\\b',
    '\\blet (me|us) know\\b',
    '\\b(looking forward to|waiting for) your (reply|response|answer)\\b',
  ].join('|'),
);
const CLOSING =
  /\b(pas besoin de (me |nous )?repondre|(aucune|sans) reponse (n'est )?(necessaire|attendue)|ne (pas repondre|repondez pas)|pour (ton |votre )?information|fyi|no (reply|response) (is )?(needed|necessary|required))\b/;
/** Accusé de réception court : « Merci ! », « Ok parfait ». */
const THANKS =
  /^(re ?: ?)?(ok|okay|merci|parfait|super|genial|top|bien recu|bien note|d'accord|ca marche|thanks|thank you|great|perfect|got it)\b/;

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase();

/** Retire le message cité d'une réponse (« Le … a écrit : », « On … wrote: »). */
export function stripQuoted(text: string): string {
  const cut =
    /(^|\s)(Le .{4,120}? a écrit\s*:|On .{4,120}? wrote:|-{3,}\s*(Message d'origine|Original Message))/s.exec(
      text,
    );
  return cut ? text.slice(0, cut.index) : text;
}

/** Gmail ignore les points et ce qui suit « + » : `a.b+c@gmail.com` est `ab@gmail.com`. */
function sameAddress(address: string): string {
  const [local = '', domain = ''] = address.toLowerCase().split('@');
  const name = local.split('+')[0]!;
  return /^(gmail|googlemail)\.com$/.test(domain)
    ? `${name.replace(/\./g, '')}@gmail.com`
    : `${name}@${domain}`;
}

/** `me` : adresse du compte Google ; inconnue, le mail est considéré comme adressé à l'utilisateur. */
export function replySignals(m: MailMeta, me: string | null): ReplySignals {
  const has = (list: string[]) => list.some((a) => sameAddress(a) === sameAddress(me!));
  const subject = m.subject ?? '';
  // L'objet d'une réponse est celui du premier message : il ne dit rien de celle-ci.
  const own = /^\s*(re|fwd?|tr)\s*:/i.test(subject) ? '' : subject;
  const snippet = normalize(stripQuoted(m.snippet))
    .replace(/https?:\/\/\S+/g, '')
    .trim();
  const text = `${normalize(own)}\n${snippet}`;
  const question = text.includes('?');
  const request = REQUEST.test(text);
  return {
    role: !me || has(m.toAddrs) ? 'to' : has(m.ccAddrs) ? 'cc' : 'none',
    recipients: m.toAddrs.length + m.ccAddrs.length,
    automated: m.automated || NO_REPLY_SENDER.test(m.fromAddr ?? ''),
    question,
    request,
    closing:
      CLOSING.test(text) || (!question && !request && snippet.length < 80 && THANKS.test(snippet)),
  };
}

/** Mail qui ne peut pas attendre de réponse, quoi qu'il contienne : jamais transmis à l'IA. */
export function isExcluded(s: ReplySignals, labels: string[]): boolean {
  return (
    s.automated ||
    s.role === 'none' ||
    labels.includes('SENT') ||
    labels.some((l) => BULK_LABELS.includes(l))
  );
}

/** `participated` : l'utilisateur a déjà écrit dans la conversation. */
export function needsReply(s: ReplySignals, participated: boolean): boolean {
  let score = 0;
  if (s.role === 'cc') score -= 2;
  else if (s.recipients <= 1) score += 2;
  else if (s.recipients <= 5) score += 1;
  if (s.recipients > 10) score -= 2;
  if (s.question) score += 2;
  if (s.request) score += 2;
  if (participated) score += 1;
  if (s.closing) score -= 3;
  return score >= REPLY_THRESHOLD;
}
