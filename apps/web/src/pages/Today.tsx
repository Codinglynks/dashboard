import { Link } from 'react-router-dom';
import type { Task, TodayView } from '@panel/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { silentSync } from '../ed/sync';
import {
  durationMinutes,
  fmtDayLong,
  fmtDuration,
  fmtTime,
  PRIORITY_LABEL,
  relativeDue,
} from '../format';
import { Alert, Badge, Button, Card, Empty, ErrorBox, Spinner, useLoad, SectionError } from '../ui';

function TaskRow({ task, tz, onToggle }: { task: Task; tz: string; onToggle: (t: Task) => void }) {
  const due = relativeDue(task.dueAt, tz);
  return (
    <li className={`item ${task.status === 'done' ? 'done' : ''}`}>
      <input
        type="checkbox"
        checked={task.status === 'done'}
        onChange={() => onToggle(task)}
        aria-label={`Terminer : ${task.title}`}
      />
      <div className="main">
        <div className="title">{task.title}</div>
        <div className="meta">
          {task.priority !== 'normal' && (
            <Badge tone={task.priority === 'low' ? 'neutral' : 'warn'}>
              {PRIORITY_LABEL[task.priority]}
            </Badge>
          )}
          {due && <Badge tone={due.overdue ? 'danger' : 'neutral'}>{due.label}</Badge>}
          {task.estimatedMinutes && <span>{fmtDuration(task.estimatedMinutes)}</span>}
          {task.scheduledStart && (
            <Badge tone="info">Planifiée {fmtTime(task.scheduledStart, tz)}</Badge>
          )}
        </div>
      </div>
    </li>
  );
}

export function Today() {
  const view = useLoad(() => api.get<TodayView>('/api/dashboard/today'));
  const v = view.data;
  const [edNeedsLogin, setEdNeedsLogin] = useState(false);

  // Synchro École Directe depuis le navigateur (comptes rattachés en mode navigateur), au plus toutes les 30 min.
  useEffect(() => {
    void silentSync()
      .then((r) => {
        if (r.status === 'ok') void view.reload();
        if (r.status === 'needs_login') setEdNeedsLogin(true);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (t: Task) => {
    await api.patch(`/api/tasks/${t.id}`, { status: t.status === 'done' ? 'todo' : 'done' });
    await view.reload();
  };

  if (view.loading && !v)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!v)
    return (
      <div className="page">
        <ErrorBox error={view.error} onRetry={() => void view.reload()} />
      </div>
    );

  const tz = v.timezone;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Aujourd'hui</h1>
          <div className="sub">{fmtDayLong(v.date)}</div>
        </div>
        <Button onClick={() => void view.reload()} busy={view.loading}>
          Actualiser
        </Button>
      </div>

      {v.integrations.googleNeedsReauth && (
        <Alert tone="warn" action={<Link to="/settings">Reconnecter</Link>}>
          La connexion Google a expiré.
        </Alert>
      )}
      {edNeedsLogin && (
        <Alert tone="info" action={<Link to="/settings">Se connecter</Link>}>
          Reconnectez-vous à École Directe dans ce navigateur pour synchroniser devoirs et notes.
        </Alert>
      )}
      {v.integrations.ecoledirecteNeedsReauth && (
        <Alert tone="warn" action={<Link to="/settings">Reconnecter</Link>}>
          La session École Directe a expiré : reconnectez-la pour continuer la synchronisation.
        </Alert>
      )}

      <div className="grid two">
        <Card title="Agenda du jour">
          {v.events.ok ? (
            v.events.data.length === 0 ? (
              <Empty>Rien de prévu aujourd'hui.</Empty>
            ) : (
              <ul className="list">
                {v.events.data.map((e) => (
                  <li key={e.id} className="item">
                    <span className="time-chip">
                      {e.allDay ? 'Journée' : `${fmtTime(e.start, tz)} – ${fmtTime(e.end, tz)}`}
                    </span>
                    <div className="main">
                      <div className="title">{e.title}</div>
                      {e.location && <div className="meta">{e.location}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <SectionError code={v.events.error} />
          )}
        </Card>

        <Card title="Créneaux libres" action={<Link to="/tasks">Planifier</Link>}>
          {v.freeSlots.ok ? (
            v.freeSlots.data.length === 0 ? (
              <Empty>Aucun créneau libre aujourd'hui.</Empty>
            ) : (
              <ul className="list">
                {v.freeSlots.data.map((s) => (
                  <li key={s.start} className="item">
                    <span className="time-chip">
                      {fmtTime(s.start, tz)} – {fmtTime(s.end, tz)}
                    </span>
                    <Badge tone="ok">{fmtDuration(durationMinutes(s.start, s.end))}</Badge>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <SectionError code={v.freeSlots.error} />
          )}
        </Card>

        <Card title="Tâches prioritaires" action={<Link to="/tasks">Tout voir</Link>}>
          {v.tasks.length === 0 ? (
            <Empty>Aucune tâche urgente. 🎉</Empty>
          ) : (
            <ul className="list">
              {v.tasks.map((t) => (
                <TaskRow key={t.id} task={t} tz={tz} onToggle={(x) => void toggle(x)} />
              ))}
            </ul>
          )}
        </Card>

        <Card
          title={`Mails non lus${v.mails.ok && v.mails.data.unreadTotal !== null ? ` (${v.mails.data.unreadTotal})` : ''}`}
          action={<Link to="/mail">Ouvrir</Link>}
        >
          {v.mails.ok ? (
            v.mails.data.messages.length === 0 ? (
              <Empty>Aucun mail non lu.</Empty>
            ) : (
              <ul className="list">
                {v.mails.data.messages.map((m) => (
                  <li key={m.id} className="item unread">
                    <div className="main">
                      <div className="title">{m.subject || '(sans objet)'}</div>
                      <div className="meta">{m.fromName ?? m.fromAddr}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <SectionError code={v.mails.error} />
          )}
        </Card>

        <Card title="Devoirs à faire" action={<Link to="/tasks">Tout voir</Link>}>
          {!v.integrations.ecoledirecte ? (
            <p className="empty">
              École Directe non rattaché. <Link to="/settings">Rattacher</Link>
            </p>
          ) : v.homework.length === 0 ? (
            <Empty>Aucun devoir en attente.</Empty>
          ) : (
            <ul className="list">
              {v.homework.map((t) => (
                <TaskRow key={t.id} task={t} tz={tz} onToggle={(x) => void toggle(x)} />
              ))}
            </ul>
          )}
        </Card>

        <Card title="Dernières notes">
          {!v.integrations.ecoledirecte ? (
            <Empty>École Directe non rattaché.</Empty>
          ) : v.grades.length === 0 ? (
            <Empty>Aucune note pour le moment.</Empty>
          ) : (
            <ul className="list">
              {v.grades.map((g) => (
                <li key={g.ref} className="item">
                  <div className="main">
                    <div className="title">
                      {g.subject} — {g.title || 'Évaluation'}
                    </div>
                    <div className="meta">
                      {g.date}
                      {g.classAvg ? ` · moyenne classe ${g.classAvg}` : ''}
                    </div>
                  </div>
                  <Badge tone="info">
                    {g.value}/{g.outOf}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
