/**
 * Planification d'une tâche (ou d'un devoir École Directe importé) dans un créneau libre : fenêtre PopUp
 * d'EDP, créneaux des 7 prochains jours (`/api/calendar/free-slots`), durée réglable, puis création de
 * l'événement Google Calendar (`POST /api/calendar/schedule`).
 */
import { useMemo, useState } from 'react';
import type { Slot, Task } from '@panel/shared';
import { api } from '../../api';
import { Button, NumberInput } from '../../edp/components';
import { durationMinutes, fmtDayShort, fmtDuration, fmtTime } from '../../format';
import { PanelEmpty, PanelError, PanelLoading, PanelModal, useAction, useLoad } from '../ui';

const DAY = 86400_000;

interface Props {
  task: Task;
  tz: string;
  onClose: () => void;
  onScheduled: (task: Task) => void;
}

export function PlanPopUp({ task, tz, onClose, onScheduled }: Props) {
  const [minutes, setMinutes] = useState(task.estimatedMinutes ?? 45);
  const [selected, setSelected] = useState<string | null>(null);
  const action = useAction();
  const slots = useLoad(() => {
    const from = new Date();
    const to = new Date(from.getTime() + 7 * DAY);
    return api.get<{ slots: Slot[] }>(
      `/api/calendar/free-slots?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
    );
  });

  // Créneaux assez longs pour la durée choisie, regroupés par jour.
  const byDay = useMemo(() => {
    const groups = new Map<string, Slot[]>();
    for (const s of slots.data?.slots ?? []) {
      if (durationMinutes(s.start, s.end) < minutes) continue;
      if (Date.parse(s.end) <= Date.now()) continue;
      const day = fmtDayShort(s.start, tz);
      groups.set(day, [...(groups.get(day) ?? []), s]);
    }
    return [...groups];
  }, [slots.data, minutes, tz]);

  const schedule = async () => {
    if (!selected) return;
    const start = new Date(Math.max(Date.parse(selected), Date.now() + 5 * 60_000));
    start.setSeconds(0, 0);
    const end = new Date(start.getTime() + minutes * 60_000);
    const res = await action.run(() =>
      api.post<{ task: Task }>('/api/calendar/schedule', {
        taskId: task.id,
        start: start.toISOString(),
        end: end.toISOString(),
      }),
    );
    if (res) onScheduled(res.task);
  };

  return (
    <PanelModal className="panel-plan-pop-up" wide onClose={onClose}>
      <h2>Planifier</h2>
      <p className="panel-plan-task">{task.title}</p>
      <label className="panel-plan-duration">
        <span>Durée</span>
        <NumberInput
          min={5}
          max={480}
          step={5}
          value={minutes}
          onChange={(v: number) => setMinutes(Math.max(5, Math.min(480, Number(v) || 5)))}
        />
        <span>minutes</span>
      </label>
      <div className="panel-plan-slots">
        {slots.loading ? (
          <PanelLoading />
        ) : slots.error ? (
          <PanelError error={slots.error} onRetry={() => void slots.reload()} />
        ) : byDay.length === 0 ? (
          <PanelEmpty>Aucun créneau libre assez long dans les 7 prochains jours.</PanelEmpty>
        ) : (
          byDay.map(([day, list]) => (
            <fieldset key={day} className="panel-plan-day">
              <legend>{day}</legend>
              <div className="panel-slots">
                {list.map((s) => (
                  <label
                    key={s.start}
                    className={`panel-slot${selected === s.start ? ' is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="plan-slot"
                      value={s.start}
                      checked={selected === s.start}
                      onChange={() => setSelected(s.start)}
                    />
                    <strong>
                      {fmtTime(s.start, tz)} – {fmtTime(s.end, tz)}
                    </strong>
                    <span className="add-date">
                      {fmtDuration(durationMinutes(s.start, s.end))} libres
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))
        )}
      </div>
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <div className="panel-pop-up-buttons">
        <Button onClick={onClose}>Annuler</Button>
        <Button
          buttonType="button"
          disabled={!selected || action.busy}
          state={action.busy ? 'submitting' : ''}
          onClick={() => void schedule()}
        >
          {action.busy ? 'Planification…' : 'Ajouter à l’agenda'}
        </Button>
      </div>
    </PanelModal>
  );
}
