/**
 * Création / modification d'une tâche du panel dans une fenêtre PopUp d'EDP (variante large) : titre,
 * description, durée estimée, priorité et échéance. Une tâche peut être liée à un devoir École Directe
 * (« Réviser pour ce contrôle ») : elle s'affiche alors dans le Cahier de textes juste après ce devoir.
 */
import { useState } from 'react';
import type { Priority, Task } from '@panel/shared';
import { Button, DropDownMenu, TextInput } from '../../edp/components';
import type { LinkedHomework } from '../../edp/EdpProvider';
import { taskData } from '../../edp/tasks';
import { dateInputFromDue, dueFromDateInput, fmtDayLong, PRIORITY_LABEL } from '../../format';
import { PanelDateInput, PanelModal, PanelTextArea, useAction } from '../ui';

const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];

interface Props {
  task?: Task | null;
  /** Création d'une tâche liée à ce devoir. */
  linkedTo?: LinkedHomework;
  /** Échéance proposée à la création (jour sélectionné dans le cahier de texte). */
  defaultDate?: string;
  tz: string;
  onClose: () => void;
  onSaved: (task: Task) => void;
  /** Suppression (tâche existante, hors tâche dérivée d'un devoir). */
  onDelete?: (task: Task) => void;
}

export function TaskEditor({ task, linkedTo, defaultDate, tz, onClose, onSaved, onDelete }: Props) {
  const [title, setTitle] = useState(
    task?.title ?? (linkedTo?.isInterrogation ? `Réviser : ${linkedTo.subject}` : ''),
  );
  const [description, setDescription] = useState(task?.description ?? '');
  const [minutes, setMinutes] = useState(
    task?.estimatedMinutes ? String(task.estimatedMinutes) : '',
  );
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'normal');
  const [due, setDue] = useState(
    task ? dateInputFromDue(task.dueAt, tz) : (linkedTo?.date ?? defaultDate ?? ''),
  );
  const action = useAction();
  const imported = task && task.source === 'ecoledirecte';
  const linked = linkedTo
    ? { subject: linkedTo.subject, date: linkedTo.date }
    : task?.linkedRef && task.linkedSubject && task.linkedDate
      ? { subject: task.linkedSubject, date: task.linkedDate }
      : null;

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
        ? taskData.update(task.id, body)
        : taskData.create({
            ...(body as { title: string }),
            ...(linkedTo && {
              linkedRef: linkedTo.ref,
              linkedDate: linkedTo.date,
              linkedSubject: linkedTo.subject,
            }),
          }),
    );
    if (res) onSaved(res);
  };

  return (
    <PanelModal className="panel-task-editor" wide onClose={onClose}>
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
            enterKeyHint="next"
            autoCapitalize="sentences"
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
            <PanelTextArea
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
              inputMode="numeric"
              enterKeyHint="done"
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
              <PanelDateInput value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          )}
        </div>
        {linked && (
          <p className="panel-muted">
            Liée au devoir de {linked.subject} du {fmtDayLong(linked.date)} : elle s’affiche avec
            lui dans le cahier de texte.
          </p>
        )}
        {imported && (
          <p className="panel-muted">
            Devoir importé d’École Directe : le titre, le contenu et l’échéance suivent le cahier de
            texte.
          </p>
        )}
        {action.error && <p className="panel-form-error">{action.error}</p>}
        <div className="panel-pop-up-buttons">
          {task && !imported && onDelete && (
            <Button className="panel-danger-button" onClick={() => onDelete(task)}>
              Supprimer
            </Button>
          )}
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
