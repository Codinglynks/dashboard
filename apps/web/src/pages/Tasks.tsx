import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { EdStatus, Priority, Suggestion, Task } from '@panel/shared';
import { api, ApiError, errorMessage } from '../api';
import { ED_ERROR_MESSAGES, EdBrowserError } from '../ed/client';
import { syncEdFromBrowser } from '../ed/sync';
import {
  DEFAULT_TZ,
  dueFromDateInput,
  fmtDateTime,
  fmtDuration,
  fmtTime,
  PRIORITY_LABEL,
  relativeDue,
} from '../format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Spinner,
  useAction,
  useLoad,
} from '../ui';

interface SuggestResponse {
  suggestions: Suggestion[];
  unplanned: { taskId: string; reason: string }[];
}

const REASONS: Record<string, string> = {
  too_long: 'trop longue pour les créneaux disponibles',
  no_slot: 'aucun créneau libre',
  no_slot_before_due: "aucun créneau avant l'échéance",
};

const SOURCE_LABEL = { manual: 'Manuelle', ecoledirecte: 'École Directe', gmail: 'Gmail' } as const;

function NewTaskForm({ tz, onCreated }: { tz: string; onCreated: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [minutes, setMinutes] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [due, setDue] = useState('');
  const { busy, error, run } = useAction();

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api.post('/api/tasks', {
            title,
            description: description || null,
            estimatedMinutes: minutes ? Number(minutes) : null,
            priority,
            dueAt: dueFromDateInput(due, tz),
          });
          setTitle('');
          setDescription('');
          setMinutes('');
          setDue('');
          setPriority('normal');
          onCreated();
        });
      }}
    >
      <Field label="Titre">
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </Field>
      <Field label="Description (facultatif)">
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="row">
        <div className="grow">
          <Field label="Durée estimée (min)">
            <input
              type="number"
              min={5}
              max={1440}
              step={5}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              inputMode="numeric"
            />
          </Field>
        </div>
        <div className="grow">
          <Field label="Priorité">
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {Object.entries(PRIORITY_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grow">
          <Field label="Échéance">
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </div>
      </div>
      <ErrorBox error={error} />
      <Button variant="primary" type="submit" busy={busy}>
        Ajouter la tâche
      </Button>
    </form>
  );
}

export function Tasks() {
  const tasks = useLoad(() => api.get<{ tasks: Task[] }>('/api/tasks'));
  const settings = useLoad(() => api.get<{ timezone: string }>('/api/settings'));
  const ed = useLoad(() => api.get<EdStatus>('/api/ecoledirecte/status'));
  const [suggest, setSuggest] = useState<SuggestResponse | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const action = useAction();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;

  const all = tasks.data?.tasks ?? [];
  const open = all.filter((t) => t.status !== 'done');
  const done = all.filter((t) => t.status === 'done');
  const byId = new Map(all.map((t) => [t.id, t]));

  const patch = async (t: Task, body: Record<string, unknown>) => {
    await action.run(async () => {
      await api.patch(`/api/tasks/${t.id}`, body);
      await tasks.reload();
    });
  };

  const syncEd = () =>
    action.run(async () => {
      try {
        if (ed.data?.mode === 'browser') {
          const r = await syncEdFromBrowser();
          if (r.status === 'needs_login') {
            setNotice({
              tone: 'danger',
              text: 'Session École Directe expirée dans ce navigateur : reconnectez-vous dans Réglages → École Directe.',
            });
            return;
          }
          if (r.status === 'ok') {
            setNotice({
              tone: 'ok',
              text: `École Directe synchronisé : ${r.homework} devoir(s), ${r.grades} note(s).`,
            });
          }
        } else {
          const r = await api.post<{ homework: number; grades: number }>('/api/ecoledirecte/sync');
          setNotice({
            tone: 'ok',
            text: `École Directe synchronisé : ${r.homework} devoir(s), ${r.grades} note(s).`,
          });
        }
        await tasks.reload();
        await ed.reload();
      } catch (err) {
        setNotice({
          tone: 'danger',
          text: err instanceof EdBrowserError ? ED_ERROR_MESSAGES[err.code] : errorMessage(err),
        });
      }
    });

  const loadSuggestions = () =>
    action.run(async () => {
      setNotice(null);
      setSuggest(await api.get<SuggestResponse>('/api/calendar/suggestions?days=7'));
    });

  const accept = async (s: Suggestion) => {
    await action.run(async () => {
      try {
        await api.post('/api/calendar/schedule', { taskId: s.taskId, start: s.start, end: s.end });
        setSuggest(
          (cur) =>
            cur && { ...cur, suggestions: cur.suggestions.filter((x) => x.taskId !== s.taskId) },
        );
        setNotice({ tone: 'ok', text: 'Événement créé dans Google Calendar.' });
        await tasks.reload();
      } catch (err) {
        setNotice({
          tone: 'danger',
          text:
            err instanceof ApiError && err.code === 'slot_busy'
              ? "Ce créneau n'est plus libre, relancez la proposition."
              : errorMessage(err),
        });
      }
    });
  };

  const unschedule = async (t: Task) => {
    await action.run(async () => {
      await api.del(`/api/calendar/schedule/${t.id}`);
      await tasks.reload();
    });
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Tâches</h1>
        <div className="btn-row">
          {ed.data?.linked && (
            <Button onClick={() => void syncEd()} busy={action.busy}>
              Synchroniser École Directe
            </Button>
          )}
          <Button variant="primary" onClick={() => void loadSuggestions()} busy={action.busy}>
            Proposer des créneaux
          </Button>
        </div>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <ErrorBox error={action.error} />
      {ed.data?.needsReauth && (
        <Alert tone="warn" action={<Link to="/settings">Reconnecter</Link>}>
          Session École Directe expirée.
        </Alert>
      )}

      {suggest && (
        <Card
          title="Créneaux proposés"
          action={
            <Button small variant="ghost" onClick={() => setSuggest(null)}>
              Fermer
            </Button>
          }
        >
          <p className="empty">
            Rien n'est créé dans votre agenda tant que vous ne validez pas un créneau.
          </p>
          {suggest.suggestions.length === 0 && suggest.unplanned.length === 0 && (
            <Empty>Aucune tâche à planifier.</Empty>
          )}
          <ul className="list">
            {suggest.suggestions.map((s) => (
              <li key={s.taskId} className="item">
                <div className="main">
                  <div className="title">{s.title}</div>
                  <div className="meta">
                    {fmtDateTime(s.start, tz)} → {fmtTime(s.end, tz)}
                  </div>
                </div>
                <Button
                  small
                  variant="primary"
                  onClick={() => void accept(s)}
                  disabled={action.busy}
                >
                  Planifier
                </Button>
              </li>
            ))}
          </ul>
          {suggest.unplanned.length > 0 && (
            <>
              <h2>Non planifiables</h2>
              <ul className="list">
                {suggest.unplanned.map((u) => (
                  <li key={u.taskId} className="item">
                    <div className="main">
                      <div className="title">{byId.get(u.taskId)?.title ?? u.taskId}</div>
                      <div className="meta">{REASONS[u.reason] ?? u.reason}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      <div className="grid two">
        <Card title={`À faire (${open.length})`} className="span-2">
          {tasks.loading && !tasks.data && <Spinner />}
          <ErrorBox error={tasks.error} onRetry={() => void tasks.reload()} />
          {tasks.data && open.length === 0 && <Empty>Aucune tâche en cours.</Empty>}
          <ul className="list">
            {open.map((t) => {
              const due = relativeDue(t.dueAt, tz);
              return (
                <li key={t.id} className="item">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => void patch(t, { status: 'done' })}
                    aria-label={`Terminer : ${t.title}`}
                  />
                  <div className="main">
                    <div className="title">{t.title}</div>
                    {t.description && <div className="meta">{t.description.slice(0, 140)}</div>}
                    <div className="meta">
                      <Badge
                        tone={
                          t.priority === 'urgent'
                            ? 'danger'
                            : t.priority === 'high'
                              ? 'warn'
                              : 'neutral'
                        }
                      >
                        {PRIORITY_LABEL[t.priority]}
                      </Badge>
                      {due && <Badge tone={due.overdue ? 'danger' : 'neutral'}>{due.label}</Badge>}
                      {t.estimatedMinutes && <span>{fmtDuration(t.estimatedMinutes)}</span>}
                      <Badge tone="info">{SOURCE_LABEL[t.source]}</Badge>
                      {t.sourceUrl && (
                        <a href={t.sourceUrl} target="_blank" rel="noreferrer noopener">
                          source ↗
                        </a>
                      )}
                      {t.scheduledStart && t.scheduledEnd && (
                        <>
                          <Badge tone="ok">📅 {fmtDateTime(t.scheduledStart, tz)}</Badge>
                          <Button small variant="ghost" onClick={() => void unschedule(t)}>
                            Annuler le créneau
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <select
                    aria-label="Priorité"
                    value={t.priority}
                    onChange={(e) => void patch(t, { priority: e.target.value })}
                    style={{ width: 'auto', minHeight: 34, padding: '4px 8px' }}
                  >
                    {Object.entries(PRIORITY_LABEL).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <Button
                    small
                    variant="danger"
                    aria-label={`Supprimer : ${t.title}`}
                    onClick={() => {
                      if (window.confirm('Supprimer cette tâche ?')) {
                        void action.run(async () => {
                          await api.del(`/api/tasks/${t.id}`);
                          await tasks.reload();
                        });
                      }
                    }}
                  >
                    ✕
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Nouvelle tâche">
          <NewTaskForm tz={tz} onCreated={() => void tasks.reload()} />
        </Card>

        <Card
          title={`Terminées (${done.length})`}
          action={
            <Button small variant="ghost" onClick={() => setShowDone(!showDone)}>
              {showDone ? 'Masquer' : 'Afficher'}
            </Button>
          }
        >
          {showDone && (
            <ul className="list">
              {done.slice(0, 30).map((t) => (
                <li key={t.id} className="item done">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => void patch(t, { status: 'todo' })}
                    aria-label={`Rouvrir : ${t.title}`}
                  />
                  <div className="main">
                    <div className="title">{t.title}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
