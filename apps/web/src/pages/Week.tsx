import { useState } from 'react';
import { addDays } from '@panel/shared';
import type { EdTimetableResponse, WeekView } from '@panel/shared';
import { api } from '../api';
import { dayOf, fmtDayShort, fmtTime, minutesInDay, todayStr } from '../format';
import { Alert, Button, Card, ErrorBox, Spinner, useLoad } from '../ui';

const FIRST_HOUR = 7;
const LAST_HOUR = 21;
const PX_PER_MIN = 0.8;

interface Positioned {
  top: number;
  height: number;
}

/** Position verticale d'un bloc dans la colonne d'un jour (clippé aux heures affichées). */
function position(startIso: string, endIso: string, day: string, tz: string): Positioned | null {
  const startDay = dayOf(startIso, tz);
  const endDay = dayOf(new Date(Date.parse(endIso) - 1).toISOString(), tz);
  if (day < startDay || day > endDay) return null;
  const s = startDay === day ? minutesInDay(startIso, tz) : 0;
  const e = endDay === day ? minutesInDay(endIso, tz) || 24 * 60 : 24 * 60;
  const from = Math.max(s, FIRST_HOUR * 60);
  const to = Math.min(e, LAST_HOUR * 60);
  if (to <= from) return null;
  return {
    top: (from - FIRST_HOUR * 60) * PX_PER_MIN,
    height: Math.max((to - from) * PX_PER_MIN, 14),
  };
}

function dayMatches(startIso: string, day: string, tz: string): boolean {
  return dayOf(startIso, tz) === day;
}

export function Week() {
  const [start, setStart] = useState<string | undefined>(undefined);
  const view = useLoad(
    () => api.get<WeekView>(`/api/dashboard/week${start ? `?start=${start}` : ''}`),
    [start],
  );
  const v = view.data;
  const firstDay = v?.days[0];
  const lastDay = v?.days[v.days.length - 1];
  // Emploi du temps École Directe, sur la même semaine que la grille. Absent si non rattaché.
  const timetable = useLoad<EdTimetableResponse>(
    () =>
      firstDay && lastDay
        ? api.get<EdTimetableResponse>(
            `/api/ecoledirecte/timetable?start=${firstDay}&end=${lastDay}`,
          )
        : Promise.resolve({ events: [] }),
    [firstDay, lastDay],
  );
  const timetableError = timetable.error && timetable.error.status !== 404 ? timetable.error : null;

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
  const today = todayStr(tz);
  const monday = v.days[0]!;
  const height = (LAST_HOUR - FIRST_HOUR) * 60 * PX_PER_MIN;
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i);
  const googleError = !v.events.ok ? v.events.error : null;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Semaine</h1>
        <div className="btn-row">
          <Button onClick={() => setStart(addDays(monday, -7))} aria-label="Semaine précédente">
            ←
          </Button>
          <Button onClick={() => setStart(undefined)}>Aujourd'hui</Button>
          <Button onClick={() => setStart(addDays(monday, 7))} aria-label="Semaine suivante">
            →
          </Button>
        </div>
      </div>

      {googleError && (
        <Alert tone="warn">
          Agenda indisponible (
          {googleError === 'google_not_connected'
            ? 'Google Calendar non connecté — voir Réglages'
            : 'réessayez plus tard'}
          ).
        </Alert>
      )}

      <Card>
        <div className="legend">
          <span>
            <i style={{ background: 'var(--event)', borderColor: 'var(--event-border)' }} />
            Événement
          </span>
          <span>
            <i style={{ background: 'var(--free)', borderColor: 'var(--free-border)' }} />
            Créneau libre
          </span>
          <span>
            <i style={{ background: 'var(--task)', borderColor: 'var(--task-border)' }} />
            Tâche planifiée
          </span>
          <span>
            <i className="legend-timetable" />
            Cours (École Directe)
          </span>
        </div>
        <div className="week-scroll">
          <div className="week">
            <div className="hours" style={{ marginTop: 40, height }}>
              {hours.map((h) => (
                <span key={h} style={{ top: (h - FIRST_HOUR) * 60 * PX_PER_MIN }}>
                  {h} h
                </span>
              ))}
            </div>
            {v.days.map((day) => (
              <div className="day-col" key={day}>
                <div className={`day-head ${day === today ? 'today' : ''}`}>{fmtDayShort(day)}</div>
                <div
                  className="day-body"
                  style={{ height, backgroundSize: `100% ${60 * PX_PER_MIN}px` }}
                >
                  {v.freeSlots.ok &&
                    v.freeSlots.data.map((s) => {
                      const p = position(s.start, s.end, day, tz);
                      return (
                        p && (
                          <div
                            key={s.start}
                            className="block free"
                            style={p}
                            title="Créneau libre"
                          />
                        )
                      );
                    })}
                  {v.events.ok &&
                    v.events.data
                      .filter((e) => !e.allDay)
                      .map((e) => {
                        const p = position(e.start, e.end, day, tz);
                        return (
                          p && (
                            <div key={e.id} className="block event" style={p} title={e.title}>
                              {fmtTime(e.start, tz)} {e.title}
                            </div>
                          )
                        );
                      })}
                  {timetable.data?.events.map((ev) => {
                    if (!dayMatches(ev.start, day, tz)) return null;
                    const p = position(ev.start, ev.end, day, tz);
                    return (
                      p && (
                        <div
                          key={`ed-${ev.id}`}
                          className={`block timetable ${ev.cancelled ? 'cancelled' : ''}`}
                          style={{ ...p, left: 3, right: 3 }}
                          title={`${ev.subject}${ev.room ? ` · ${ev.room}` : ''}${ev.cancelled ? ' (annulé)' : ''}`}
                        >
                          {fmtTime(ev.start, tz)} {ev.subject}
                          {ev.room && <span className="block-sub"> · {ev.room}</span>}
                        </div>
                      )
                    );
                  })}
                  {v.scheduledTasks.map((t) => {
                    if (!t.scheduledStart || !t.scheduledEnd) return null;
                    const p = position(t.scheduledStart, t.scheduledEnd, day, tz);
                    return (
                      p && (
                        <div
                          key={t.id}
                          className="block task"
                          style={{ ...p, left: '38%' }}
                          title={t.title}
                        >
                          ✅ {t.title}
                        </div>
                      )
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        {timetableError && (
          <Alert tone="warn">
            Emploi du temps indisponible :{' '}
            {timetableError.code === 'reauth_required'
              ? 'reconnectez École Directe dans les réglages.'
              : 'réessayez plus tard.'}
          </Alert>
        )}
        {v.events.ok && v.events.data.some((e) => e.allDay) && (
          <p className="empty">
            Toute la journée :{' '}
            {v.events.data
              .filter((e) => e.allDay)
              .map((e) => `${e.title} (${fmtDayShort(e.start.slice(0, 10))})`)
              .join(', ')}
          </p>
        )}
      </Card>
    </div>
  );
}
