import { describe, expect, it } from 'vitest';
import type { MailMeta } from '../src/integrations/google/gmail';
import { isExcluded, needsReply, replySignals, stripQuoted } from '../src/services/mail-replies';

const ME = 'moi@example.com';
const meta = (over: Partial<MailMeta> = {}): MailMeta => ({
  id: 'm1',
  threadId: 't1',
  fromName: 'Lucie',
  fromAddr: 'lucie@example.com',
  to: ME,
  subject: 'Projet',
  dateTs: 0,
  labelIds: ['INBOX'],
  hasAttachments: false,
  toAddrs: [ME],
  ccAddrs: [],
  automated: false,
  snippet: '',
  ...over,
});
const others = (n: number) => Array.from({ length: n }, (_, i) => `autre${i}@example.com`);
const excluded = (m: MailMeta) => isExcluded(replySignals(m, ME), m.labelIds);
const toReply = (over: Partial<MailMeta>, participated = false) =>
  !excluded(meta(over)) && needsReply(replySignals(meta(over), ME), participated);

describe('mails à répondre : règles de filtrage', () => {
  it.each([
    ['question au seul destinataire', { snippet: 'Tu viens samedi ?' }],
    ['question dans l’objet', { subject: 'Ciné ce soir ?' }],
    ['demande sans point d’interrogation', { snippet: 'Merci de me confirmer votre présence.' }],
    ['apostrophe typographique', { snippet: 'J’attends ta réponse avant ce soir' }],
    ['anglais', { snippet: 'Could you send me the file' }],
    ['petit groupe', { toAddrs: [ME, ...others(3)], snippet: 'Qui apporte le matériel ?' }],
    [
      'en copie mais question et demande',
      { toAddrs: others(1), ccAddrs: [ME], snippet: 'Peux-tu relire, stp ? RSVP' },
      false,
    ],
  ] as [string, Partial<MailMeta>, boolean?][])('%s', (_, over, expected = true) => {
    expect(toReply(over)).toBe(expected);
  });

  it.each([
    ['simple information', { snippet: 'Le cours est déplacé en salle 12.' }],
    ['remerciement', { subject: 'Re: Projet ?', snippet: 'Merci beaucoup !' }],
    ['aucune réponse attendue', { snippet: 'Vu ? Pas besoin de répondre.' }],
    ['en copie', { toAddrs: others(1), ccAddrs: [ME], snippet: 'Tu peux relire ?' }],
    ['grand groupe', { toAddrs: [ME, ...others(12)], snippet: 'Qui vient ?' }],
    ['question seulement dans une adresse web', { snippet: 'Le lien : https://a.example/?id=1' }],
    [
      'question du message cité',
      { snippet: 'C’est fait. Le lun. 3 nov. 2026 à 10:00, Moi <moi@example.com> a écrit : Ok ?' },
    ],
  ] as [string, Partial<MailMeta>][])('pas de réponse : %s', (_, over) => {
    expect(toReply(over)).toBe(false);
  });

  it('exclut d’office copie cachée, envois automatiques, publicités et mails envoyés', () => {
    const snippet = 'Pouvez-vous répondre ?';
    expect(excluded(meta({ snippet }))).toBe(false);
    expect(excluded(meta({ snippet, toAddrs: others(1) }))).toBe(true);
    expect(excluded(meta({ snippet, toAddrs: [] }))).toBe(true);
    expect(excluded(meta({ snippet, automated: true }))).toBe(true);
    expect(excluded(meta({ snippet, fromAddr: 'no-reply@site.example' }))).toBe(true);
    expect(excluded(meta({ snippet, labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'] }))).toBe(true);
    expect(excluded(meta({ snippet, labelIds: ['SENT', 'INBOX'] }))).toBe(true);
  });

  it('reconnaît les variantes d’une adresse Gmail', () => {
    const m = meta({ toAddrs: ['Alex.Martin+panel@gmail.com'] });
    expect(replySignals(m, 'alexmartin@gmail.com').role).toBe('to');
    expect(replySignals(m, 'alex@gmail.com').role).toBe('none');
  });

  it('une conversation à laquelle on participe compte davantage', () => {
    const over = { toAddrs: [ME, ...others(1)], snippet: 'On part sur ton avis' };
    expect(toReply(over)).toBe(true);
    const plain = { toAddrs: [ME], snippet: 'Voici la suite du document.' };
    expect(toReply(plain, false)).toBe(false);
    expect(toReply(plain, true)).toBe(true);
  });

  it('retire le message cité', () => {
    expect(stripQuoted('Oui.\nOn Mon, Nov 3, 2026 at 10:00 Moi wrote:\n> ça va ?').trim()).toBe(
      'Oui.',
    );
  });
});
