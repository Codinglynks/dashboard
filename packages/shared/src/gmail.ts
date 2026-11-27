import { z } from 'zod';

export interface MailSummary {
  id: string;
  threadId: string | null;
  fromName: string | null;
  fromAddr: string | null;
  subject: string | null;
  /** ISO 8601 */
  date: string | null;
  unread: boolean;
}

export interface MailDetail extends MailSummary {
  to: string | null;
  text: string;
  hasHtmlOnly: boolean;
}

export interface MailListResponse {
  messages: MailSummary[];
  unreadTotal: number | null;
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
}

export const sendMailSchema = z.object({
  to: z.string().trim().email().max(254),
  subject: z.string().trim().min(1).max(200),
  body: z.string().min(1).max(20000),
});
