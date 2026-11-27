import { useEffect, useState } from 'react';
import type { SettingsInput } from '@panel/shared';
import { api } from '../api';
import { WEEKDAYS } from '../format';
import { Alert, Button, Card, ErrorBox, Field, Spinner, useAction, useLoad } from '../ui';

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

/** Règles utilisées pour calculer les créneaux libres. */
export function TimeRulesSection() {
  const loaded = useLoad(() => api.get<SettingsInput>('/api/settings'));
  const [s, setS] = useState<SettingsInput | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (loaded.data) setS(loaded.data);
  }, [loaded.data]);

  if (!s)
    return (
      <Card title="Temps libre">
        {loaded.loading ? <Spinner /> : <ErrorBox error={loaded.error} />}
      </Card>
    );

  const toggleDay = (d: number) =>
    setS({
      ...s,
      excludedDays: s.excludedDays.includes(d)
        ? s.excludedDays.filter((x) => x !== d)
        : [...s.excludedDays, d].sort(),
    });
  const zones = ZONES.includes(s.timezone) ? ZONES : [s.timezone, ...ZONES];

  return (
    <Card title="Temps libre">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void run(async () => {
            await api.put('/api/settings', s);
            setSaved(true);
          });
        }}
      >
        <Field label="Fuseau horaire">
          <select value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })}>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </Field>
        <div className="row">
          <div className="grow">
            <Field label="Début de journée">
              <input
                type="time"
                value={s.dayStart}
                onChange={(e) => setS({ ...s, dayStart: e.target.value })}
                required
              />
            </Field>
          </div>
          <div className="grow">
            <Field label="Fin de journée">
              <input
                type="time"
                value={s.dayEnd}
                onChange={(e) => setS({ ...s, dayEnd: e.target.value })}
                required
              />
            </Field>
          </div>
          <div className="grow">
            <Field label="Créneau minimum (min)">
              <input
                type="number"
                min={10}
                max={240}
                step={5}
                value={s.minSlotMinutes}
                onChange={(e) => setS({ ...s, minSlotMinutes: Number(e.target.value) })}
              />
            </Field>
          </div>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label">Jours exclus</legend>
          <div className="btn-row">
            {WEEKDAYS.map((label, d) => (
              <label key={d} className="row" style={{ gap: 4 }}>
                <input
                  type="checkbox"
                  checked={s.excludedDays.includes(d)}
                  onChange={() => toggleDay(d)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <span className="field-label">Pauses</span>
          {s.breaks.map((b, i) => (
            <div className="row" key={i} style={{ marginTop: 6 }}>
              <input
                type="time"
                aria-label="Début de pause"
                value={b.start}
                onChange={(e) =>
                  setS({
                    ...s,
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                  })
                }
                style={{ width: 130 }}
              />
              <span>→</span>
              <input
                type="time"
                aria-label="Fin de pause"
                value={b.end}
                onChange={(e) =>
                  setS({
                    ...s,
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                  })
                }
                style={{ width: 130 }}
              />
              <Button
                type="button"
                small
                variant="danger"
                onClick={() => setS({ ...s, breaks: s.breaks.filter((_, j) => j !== i) })}
              >
                ✕
              </Button>
            </div>
          ))}
          {s.breaks.length < 6 && (
            <Button
              type="button"
              small
              variant="ghost"
              onClick={() =>
                setS({ ...s, breaks: [...s.breaks, { start: '12:00', end: '13:00' }] })
              }
            >
              + Ajouter une pause
            </Button>
          )}
        </div>
        {saved && <Alert tone="ok">Réglages enregistrés.</Alert>}
        <ErrorBox error={error} />
        <Button variant="primary" type="submit" busy={busy}>
          Enregistrer
        </Button>
      </form>
    </Card>
  );
}
