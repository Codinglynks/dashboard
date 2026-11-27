import type { EdBrowserContext, EdStatus } from '@panel/shared';
import { api } from '../api';
import { edFetchAll, EdBrowserError } from './client';
import { edSession } from './session';

export type SyncOutcome =
  | { status: 'ok'; homework: number; grades: number }
  | { status: 'skipped' }
  | { status: 'needs_login' }
  | { status: 'student_required' };

const STALE_MINUTES = 30;

/**
 * Synchronise École Directe DEPUIS LE NAVIGATEUR : récupère devoirs et notes chez École Directe
 * (avec le jeton gardé dans l'onglet) puis les transmet au serveur Panel, qui les enregistre.
 */
export async function syncEdFromBrowser(): Promise<SyncOutcome> {
  const ctx = await api.get<EdBrowserContext>('/api/ecoledirecte/browser-context');
  if (!ctx.linked || ctx.mode !== 'browser') return { status: 'skipped' };
  if (!ctx.selectedStudentId) return { status: 'student_required' };
  const token = edSession.getToken();
  if (!token) return { status: 'needs_login' };

  let data;
  try {
    data = await edFetchAll(token, ctx.selectedStudentId);
  } catch (err) {
    if (err instanceof EdBrowserError && err.code === 'token_expired') {
      edSession.clearToken();
      return { status: 'needs_login' };
    }
    throw err;
  }
  edSession.setToken(data.token);
  const res = await api.post<{ homework: number; grades: number }>('/api/ecoledirecte/import', {
    studentId: ctx.selectedStudentId,
    homework: data.homework,
    grades: data.grades,
  });
  return { status: 'ok', homework: res.homework, grades: res.grades };
}

/** Synchro automatique à l'ouverture de l'app, seulement si la dernière date de plus de 30 min. */
export async function silentSync(): Promise<SyncOutcome> {
  const status = await api.get<EdStatus>('/api/ecoledirecte/status');
  if (!status.linked || status.mode !== 'browser') return { status: 'skipped' };
  if (status.lastSyncAt && Date.now() - Date.parse(status.lastSyncAt) < STALE_MINUTES * 60_000) {
    return { status: 'skipped' };
  }
  return syncEdFromBrowser();
}
