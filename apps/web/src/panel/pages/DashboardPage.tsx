/**
 * Accueil : tableau de bord d'EDP (dernières notes, devoirs surveillés, cahier de texte) et, dans la colonne
 * de droite, les fenêtres du panel : agenda du jour, créneaux libres, tâches prioritaires, mails à répondre et non lus
 * (`/api/dashboard/today`, `/api/dashboard/today/slots`).
 */
import type { ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  CalendarEvent,
  FreeSlots,
  MailSummary,
  MailToReply,
  Section,
  Task,
  TodayView,
} from '@panel/shared';
import { api } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { mailHash } from '../../edp/gmail-adapter';
import { Window, WindowHeader } from '../../edp/components';
import VDashboard from '../../vendor/edp/components/app/Dashboard/Dashboard';
import {
  durationMinutes,
  fmtDayShort,
  fmtDuration,
  fmtTime,
  PRIORITY_LABEL,
  relativeDue,
  replyDetails,
} from '../../format';
import { useIntegrations } from '../AppShell';
import { PanelEmpty, PanelError, PanelLoading, PanelNotice, PanelWindowBody, useLoad } from '../ui';
import { CoursesNotice } from '../tasks/CoursesNotice';
import { schoolNotice } from './EdNotLinked';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Dashboard = VDashboard as ComponentType<any>;

const SECTION_ERRORS: Record<string, string> = {
  google_disabled: 'Google n’est pas configuré sur cette instance.',
  google_not_connected: 'Connectez Google Calendar dans les paramètres pour afficher votre agenda.',
  google_reauth_required: 'La connexion Google a expiré : reconnectez-la dans les paramètres.',
  google_error: 'Google est momentanément indisponible.',
};

function SectionError({ section }: { section: Section<unknown> }) {
  if (section.ok) return null;
  return (
    <p className="panel-muted">{SECTION_ERRORS[section.error] ?? 'Indisponible pour le moment.'}</p>
  );
}

function AgendaWindow({ today, tz }: { today: TodayView | undefined; tz: string }) {
  const navigate = useNavigate();
  const events: CalendarEvent[] = today?.events.ok ? today.events.data : [];
  return (
    <Window className="panel-window panel-agenda-window">
      <WindowHeader onClick={() => navigate('../agenda')}>
        <h2>Agenda du jour</h2>
      </WindowHeader>
      <PanelWindowBody>
        {!today ? (
          <PanelLoading />
        ) : !today.events.ok ? (
          <SectionError section={today.events} />
        ) : events.length === 0 ? (
          <PanelEmpty>Rien de prévu aujourd’hui dans votre agenda.</PanelEmpty>
        ) : (
          <ul className="panel-task-list is-compact">
            {events.map((e) => (
              <li
                key={e.id}
                className={`panel-task panel-task-compact detailed-task${e.taskId ? ' is-task' : ''}`}
              >
                <h4>{e.title}</h4>
                <span className="add-date">
                  {[
                    e.allDay ? 'Journée' : `${fmtTime(e.start, tz)} – ${fmtTime(e.end, tz)}`,
                    e.location,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PanelWindowBody>
    </Window>
  );
}

/** Chargée à part : un emploi du temps lent ne retarde pas les autres fenêtres. */
function SlotsWindow({ tz }: { tz: string }) {
  const navigate = useNavigate();
  const free = useLoad(() => api.get<Section<FreeSlots>>('/api/dashboard/today/slots'));
  const issue = free.data?.ok ? free.data.data.coursesIssue : null;
  return (
    <Window className="panel-window panel-slots-window" growthFactor={issue ? 1.5 : 1}>
      <WindowHeader onClick={() => navigate('../agenda')}>
        <h2>Créneaux libres</h2>
      </WindowHeader>
      <PanelWindowBody>
        {free.error ? (
          <PanelError error={free.error} onRetry={() => void free.reload()} />
        ) : !free.data ? (
          <PanelLoading />
        ) : !free.data.ok ? (
          <SectionError section={free.data} />
        ) : (
          <>
            <CoursesNotice issue={issue} tz={tz} />
            {free.data.data.slots.length === 0 ? (
              <PanelEmpty>Aucun créneau libre aujourd’hui.</PanelEmpty>
            ) : (
              <ul className="panel-slots">
                {free.data.data.slots.map((s) => (
                  <li key={s.start} className="panel-slot">
                    <strong>
                      {fmtTime(s.start, tz)} – {fmtTime(s.end, tz)}
                    </strong>
                    <span className="add-date">{fmtDuration(durationMinutes(s.start, s.end))}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </PanelWindowBody>
    </Window>
  );
}

function TasksWindow({ today, tz }: { today: TodayView | undefined; tz: string }) {
  const navigate = useNavigate();
  const tasks: Task[] = (today?.tasks ?? []).slice(0, 6);
  return (
    <Window className="panel-window panel-tasks-window">
      <WindowHeader onClick={() => navigate('../homeworks')}>
        <h2>Tâches prioritaires</h2>
      </WindowHeader>
      <PanelWindowBody>
        {!today ? (
          <PanelLoading />
        ) : tasks.length === 0 ? (
          <PanelEmpty>Aucune tâche en cours.</PanelEmpty>
        ) : (
          <ul className="panel-task-list is-compact">
            {tasks.map((t) => {
              const due = relativeDue(t.dueAt, tz);
              return (
                <li key={t.id} className="panel-task panel-task-compact detailed-task">
                  <div className="task-header">
                    <h4 className="panel-task-name">{t.title}</h4>
                    <span className={`panel-priority panel-priority-${t.priority}`}>
                      {PRIORITY_LABEL[t.priority]}
                    </span>
                  </div>
                  <span className={`add-date${due?.overdue ? ' is-overdue' : ''}`}>
                    {[
                      due?.label,
                      t.estimatedMinutes ? fmtDuration(t.estimatedMinutes) : null,
                      t.scheduledStart
                        ? `planifiée ${fmtDayShort(t.scheduledStart, tz)} ${fmtTime(t.scheduledStart, tz)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </PanelWindowBody>
    </Window>
  );
}

/** Masquée quand aucun mail n'attend de réponse. */
function ReplyWindow({ today, tz }: { today: TodayView | undefined; tz: string }) {
  const navigate = useNavigate();
  // `toReply` manque dans une réponse gardée hors ligne avant son ajout.
  const mails: MailToReply[] = (today?.mails.ok && today.mails.data.toReply) || [];
  if (!today?.mails.ok || mails.length === 0) return null;
  return (
    <Window className="panel-window panel-reply-window" growthFactor={mails.length > 1 ? 2 : 1}>
      <WindowHeader onClick={() => navigate('../gmail')}>
        <h2>Mails à répondre ({today.mails.data.toReplyTotal})</h2>
      </WindowHeader>
      <PanelWindowBody>
        <ul className="panel-task-list is-compact">
          {mails.map((m) => {
            const { label, soon } = replyDetails(m.reply, tz);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  className="panel-task panel-task-compact panel-task-button detailed-task"
                  onClick={() => navigate(`../gmail${mailHash('INBOX', m.threadId ?? m.id)}`)}
                >
                  <h4>{m.subject || '(sans objet)'}</h4>
                  <span className={`add-date${soon ? ' is-overdue' : ''}`}>
                    {[m.fromName || m.fromAddr, label || (m.date && fmtDayShort(m.date, tz))]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </PanelWindowBody>
    </Window>
  );
}

function MailWindow({ today, tz }: { today: TodayView | undefined; tz: string }) {
  const navigate = useNavigate();
  const mails: MailSummary[] = today?.mails.ok ? today.mails.data.messages.slice(0, 5) : [];
  const unread = today?.mails.ok ? today.mails.data.unreadTotal : null;
  return (
    <Window className="panel-window panel-mail-window">
      <WindowHeader onClick={() => navigate('../gmail')}>
        <h2>Mails non lus{unread ? ` (${unread})` : ''}</h2>
      </WindowHeader>
      <PanelWindowBody>
        {!today ? (
          <PanelLoading />
        ) : !today.mails.ok ? (
          <SectionError section={today.mails} />
        ) : mails.length === 0 ? (
          <PanelEmpty>Aucun mail non lu.</PanelEmpty>
        ) : (
          <ul className="panel-task-list is-compact">
            {mails.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  className="panel-task panel-task-compact panel-task-button detailed-task"
                  onClick={() => navigate(`../gmail${mailHash('INBOX', m.threadId ?? m.id)}`)}
                >
                  <h4>{m.subject || '(sans objet)'}</h4>
                  <span className="add-date">
                    {m.fromName || m.fromAddr}
                    {m.date ? ` • ${fmtTime(m.date, tz)}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelWindowBody>
    </Window>
  );
}

export function DashboardPage() {
  const edp = useEdp();
  const { ed, google, config } = useIntegrations();
  const today = useLoad(() => api.get<TodayView>('/api/dashboard/today'));
  const tz = today.data?.timezone ?? 'Europe/Paris';
  const edEnabled = Boolean(ed?.linked);
  const googleEnabled = Boolean(google?.enabled);
  const gmailEnabled = Boolean(google?.enabled && google.gmailEnabled);

  const panelWindows = (
    <>
      {today.error ? (
        <Window className="panel-window">
          <PanelWindowBody>
            <PanelError error={today.error} onRetry={() => void today.reload()} />
          </PanelWindowBody>
        </Window>
      ) : null}
      {gmailEnabled && <ReplyWindow today={today.data} tz={tz} />}
      {googleEnabled && <AgendaWindow today={today.data} tz={tz} />}
      {/* Autre élève ou reconnexion : les créneaux sont recalculés. */}
      <SlotsWindow key={`${ed?.selectedStudentId}:${ed?.needsReauth}`} tz={edp.timezone} />
      <TasksWindow today={today.data} tz={tz} />
      {gmailEnabled && <MailWindow today={today.data} tz={tz} />}
    </>
  );

  const notice = schoolNotice(config, 'vos notes, le cahier de texte et l’emploi du temps');
  const edPlaceholder = (
    <Window className="panel-window panel-ed-placeholder" growthFactor={2.5}>
      <WindowHeader>
        <h2>{notice.heading}</h2>
      </WindowHeader>
      <PanelWindowBody>
        <PanelNotice title={notice.title} to="../settings/connexions" linkLabel={notice.linkLabel}>
          {config.edServerEnabled || config.pronoteEnabled
            ? notice.text
            : 'Le relais École Directe n’est pas configuré sur cette instance : les notes et devoirs ne sont pas disponibles.'}
        </PanelNotice>
      </PanelWindowBody>
    </Window>
  );

  return (
    <Dashboard
      fetchUserGrades={edp.fetchUserGrades}
      grades={edp.grades}
      fetchHomeworks={edp.fetchHomeworks}
      activeAccount={edp.activeAccount}
      isLoggedIn={edp.isLoggedIn}
      useUserData={edp.useUserData}
      sortGrades={edp.sortGrades}
      isTabletLayout={edp.isTabletLayout}
      edEnabled={edEnabled}
      panelWindows={panelWindows}
      edPlaceholder={edPlaceholder}
    />
  );
}
