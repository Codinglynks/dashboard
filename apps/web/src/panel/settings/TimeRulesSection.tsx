/** Paramètres › Temps libre : règles de calcul des créneaux libres. */
import { useEffect, useState } from 'react';
import type { SettingsInput } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, DropDownMenu } from '../../edp/components';
import { WEEKDAYS } from '../../format';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { Message } from './SecurityForms';

const ZONES = [
  'Europe/Paris',
  'Europe/Brussels',
  'Europe/Zurich',
  'Europe/London',
  'America/Montreal',
  'America/New_York',
  'Africa/Casablanca',
  'Indian/Reunion',
  'Pacific/Noumea',
  'UTC',
];

export function TimeRulesSection() {
  const loaded = useLoad(() => api.get<SettingsInput>('/api/settings'));
  const [s, setS] = useState<SettingsInput | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();
  useEffect(() => {
    if (loaded.data) setS(loaded.data);
  }, [loaded.data]);

  if (loaded.loading && !s) return <PanelLoading />;
  if (loaded.error) return <PanelError error={loaded.error} onRetry={() => void loaded.reload()} />;
  if (!s) return null;
  const update = (patch: Partial<SettingsInput>) => {
    setOk(null);
    setS({ ...s, ...patch });
  };

  return (
    <form
      className="panel-time-rules"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.put('/api/settings', s);
          setOk('Règles enregistrées : les créneaux libres sont recalculés.');
        });
      }}
    >
      <p className="panel-muted">
        Ces règles servent à calculer vos créneaux libres (agenda, planification des tâches).
      </p>
      <div className="setting">
        <span>Fuseau horaire</span>
        <DropDownMenu
          name="panel-timezone"
          options={ZONES.includes(s.timezone) ? ZONES : [s.timezone, ...ZONES]}
          selected={s.timezone}
          onChange={(v: string) => update({ timezone: v })}
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-day-start">Début de journée</label>
        <input
          id="panel-day-start"
          className="panel-input panel-time-input"
          type="time"
          value={s.dayStart}
          onChange={(e) => update({ dayStart: e.target.value })}
          required
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-day-end">Fin de journée</label>
        <input
          id="panel-day-end"
          className="panel-input panel-time-input"
          type="time"
          value={s.dayEnd}
          onChange={(e) => update({ dayEnd: e.target.value })}
          required
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-min-slot">Créneau minimum (minutes)</label>
        <input
          id="panel-min-slot"
          className="panel-input panel-time-input"
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          min={10}
          max={240}
          step={5}
          value={s.minSlotMinutes}
          onChange={(e) => update({ minSlotMinutes: Number(e.target.value) })}
          required
        />
      </div>
      <div className="setting">
        <div className="panel-connection-text">
          <label htmlFor="panel-travel">Temps de trajet (minutes)</label>
          <span className="panel-muted" id="panel-travel-help">
            Prévu quand un événement de Google Agenda a lieu à un autre endroit. 0 pour ne prévoir
            aucun trajet.
          </span>
        </div>
        <input
          id="panel-travel"
          className="panel-input panel-time-input"
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          min={0}
          max={240}
          step={5}
          value={s.travelMinutes}
          onChange={(e) => update({ travelMinutes: Number(e.target.value) })}
          aria-describedby="panel-travel-help"
          required
        />
      </div>
      <div className="setting panel-setting-column" id="panel-lunch">
        <CheckBox
          id="panel-lunch-enabled"
          label="Retirer l’heure du déjeuner des créneaux libres"
          checked={s.lunchEnabled}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            update({ lunchEnabled: e.target.checked })
          }
        />
        {s.lunchEnabled && (
          <ul className="panel-breaks">
            <li>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Début du déjeuner"
                value={s.lunchStart}
                onChange={(e) => update({ lunchStart: e.target.value })}
                required
              />
              <span>à</span>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Fin du déjeuner"
                value={s.lunchEnd}
                onChange={(e) => update({ lunchEnd: e.target.value })}
                required
              />
            </li>
          </ul>
        )}
      </div>
      <div className="setting panel-setting-column">
        <span>Autres pauses</span>
        <ul className="panel-breaks">
          {s.breaks.map((b, i) => (
            <li key={i}>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Début de pause"
                value={b.start}
                onChange={(e) =>
                  update({
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                  })
                }
              />
              <span>à</span>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Fin de pause"
                value={b.end}
                onChange={(e) =>
                  update({
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                  })
                }
              />
              <Button onClick={() => update({ breaks: s.breaks.filter((_, j) => j !== i) })}>
                Retirer
              </Button>
            </li>
          ))}
        </ul>
        {s.breaks.length < 6 && (
          <Button
            onClick={() => update({ breaks: [...s.breaks, { start: '12:00', end: '13:00' }] })}
          >
            Ajouter une pause
          </Button>
        )}
      </div>
      <div className="setting panel-setting-column">
        <span>Jours sans créneau libre</span>
        <div className="panel-weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <CheckBox
              key={d}
              id={`panel-excluded-day-${d}`}
              label={WEEKDAYS[d]}
              checked={s.excludedDays.includes(d)}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                update({
                  excludedDays: e.target.checked
                    ? [...s.excludedDays, d]
                    : s.excludedDays.filter((x) => x !== d),
                })
              }
            />
          ))}
        </div>
      </div>
      <Message error={action.error} ok={ok} />
      <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
        Enregistrer les règles
      </Button>
    </form>
  );
}
