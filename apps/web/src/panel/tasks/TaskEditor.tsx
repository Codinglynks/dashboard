/**
 * Création / modification d'une tâche du panel dans une fenêtre PopUp d'EDP : titre, description, durée
 * estimée, priorité et échéance.
 */
import { useState } from 'react';
import type { Priority, Task } from '@panel/shared';
import { api } from '../../api';
import { Button, DropDownMenu, TextInput } from '../../edp/components';
import { dateInputFromDue, dueFromDateInput, PRIORITY_LABEL } from '../../format';
import { PanelModal, useAction } from '../ui';

const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];

interface Props {
  task?: Task | null;
  tz: string;
  onClose: () => void;
  onSaved: (task: Task) => void;
}

export function TaskEditor({ task, tz, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [minutes, setMinutes] = useState(
    task?.estimatedMinutes ? String(task.estimatedMinutes) : '',
  );
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'normal');
  const [due, setDue] = useState(dateInputFromDue(task?.dueAt ?? null, tz));
  const action = useAction();
  const imported = task && task.source === 'ecoledirecte';

  const save = async () => {
    const estimated = minutes.trim() ? Number.parseInt(minutes, 10) : null;
    const body = imported
      ? { estimatedMinutes: estimated, priority }
      : {
          title: title.trim(),
          description: description.trim() || null,
          estimatedMinutes: estimated,
          priority,
          dueAt: dueFromDateInput(due, tz),
        };
    const res = await action.run(() =>
      task
        ? api.patch<{ task: Task }>(`/api/tasks/${task.id}`, body)
        : api.post<{ task: Task }>('/api/tasks', body),
    );
    if (res) onSaved(res.task);
  };

  return (
    <PanelModal className="panel-task-editor" onClose={onClose}>
      <h2>{task ? 'Modifier la tâche' : 'Nouvelle tâche'}</h2>
      <form
        className="panel-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="panel-field">
          <span>Titre</span>
          <TextInput
            textType="text"
            placeholder="Ex. : réviser le chapitre 4"
            value={title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
            isRequired={!imported}
            disabled={Boolean(imported)}
            warningMessage="Titre requis"
            maxLength={200}
          />
        </label>
        {!imported && (
          <label className="panel-field">
            <span>Description</span>
            <textarea
              className="panel-textarea"
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        )}
        <div className="panel-field-row">
          <label className="panel-field">
            <span>Durée estimée (min)</span>
            <TextInput
              textType="number"
              placeholder="45"
              min={5}
              max={1440}
              value={minutes}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMinutes(e.target.value)}
            />
          </label>
          <div className="panel-field">
            <span>Priorité</span>
            <DropDownMenu
              name="task-priority"
              options={PRIORITIES}
              displayedOptions={PRIORITIES.map((p) => PRIORITY_LABEL[p])}
              selected={priority}
              onChange={(v: Priority) => setPriority(v)}
            />
          </div>
          {!imported && (
            <label className="panel-field">
              <span>Échéance</span>
              <input
                className="panel-date-input"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
          )}
        </div>
        {imported && (
          <p className="panel-muted">
            Devoir importé d’École Directe : le titre, le contenu et l’échéance suivent le cahier de
            texte.
          </p>
        )}
        {action.error && <p className="panel-form-error">{action.error}</p>}
        <div className="panel-pop-up-buttons">
          <Button onClick={onClose}>Annuler</Button>
          <Button
            buttonType="submit"
            state={action.busy ? 'submitting' : ''}
            disabled={action.busy}
          >
            {task ? 'Enregistrer' : 'Créer'}
          </Button>
        </div>
      </form>
    </PanelModal>
  );
}
