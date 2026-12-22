import type { MailLabel, MailThread } from '@panel/shared';
import { describe, expect, it } from 'vitest';
import {
  encodeHtml,
  mailHash,
  moveChange,
  parseMailHash,
  replySubject,
  toEdpMail,
} from '../src/edp/gmail-adapter';

const thread: MailThread = {
  id: 'th1',
  lastMessageId: 'm3',
  author: 'Lucie Dupré',
  subject: 'Projet de SVT',
  date: '2026-12-20T10:00:00.000Z',
  unread: true,
  messageCount: 3,
  hasAttachments: true,
};
const label = (id: string, kind: MailLabel['kind']): MailLabel => ({ id, name: id, kind });

describe('conversations Gmail → messages de l’Inbox d’EDP', () => {
  it('une conversation est une ligne, avec son nombre de messages', () => {
    expect(toEdpMail(thread, 'INBOX')).toMatchObject({
      id: 'th1',
      folderId: 'INBOX',
      from: { nom: 'Lucie Dupré (3)' },
      read: false,
      files: [{}],
    });
    expect(toEdpMail({ ...thread, messageCount: 1 }, 'INBOX').from.nom).toBe('Lucie Dupré');
  });

  it('expéditeur et objet absents', () => {
    const mail = toEdpMail(
      { ...thread, author: null, subject: null, messageCount: 1, hasAttachments: false },
      'INBOX',
    );
    expect(mail).toMatchObject({
      from: { nom: 'Expéditeur inconnu' },
      subject: '(sans objet)',
      files: [],
    });
  });
});

describe('déplacement', () => {
  it('retire le dossier d’origine s’il est modifiable', () => {
    expect(moveChange(label('INBOX', 'inbox'), 'Label_1')).toEqual({
      add: ['Label_1'],
      remove: ['INBOX'],
    });
    expect(moveChange(label('ARCHIVE', 'archive'), 'INBOX')).toEqual({
      add: ['INBOX'],
      remove: [],
    });
    expect(moveChange(label('TRASH', 'trash'), 'INBOX')).toEqual({
      add: ['INBOX'],
      remove: ['TRASH'],
    });
    expect(moveChange(label('SENT', 'sent'), 'Label_1').remove).toEqual([]);
    expect(moveChange(undefined, 'Label_1').remove).toEqual([]);
  });
});

describe('adresse d’une conversation', () => {
  it('aller-retour, même avec un tiret dans le libellé', () => {
    for (const id of ['INBOX', 'Label_12', 'mon-libelle'])
      expect(parseMailHash(mailHash(id, 'th1'))).toEqual({ label: id, thread: 'th1' });
  });

  it('sans libellé ou vide', () => {
    expect(parseMailHash('#th1')).toEqual({ label: null, thread: 'th1' });
    expect(parseMailHash('')).toEqual({ label: null, thread: null });
    expect(mailHash('INBOX', null)).toBe('#');
  });
});

it('contenu échappé puis encodé en base64 UTF-8', () => {
  const decoded = Buffer.from(encodeHtml('<p>Été & hiver</p>'), 'base64').toString('utf8');
  expect(decoded).toBe('&lt;p>Été &amp; hiver&lt;/p>');
});

it('objet d’une réponse', () => {
  expect(replySubject('Projet')).toBe('Re: Projet');
  expect(replySubject('RE : Projet')).toBe('RE : Projet');
  expect(replySubject(null)).toBe('Re:');
});
