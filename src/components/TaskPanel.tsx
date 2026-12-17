import { useEffect, useState, type FormEvent } from 'react';
import type { Profile, Task, TaskStatus } from '../lib/types';
import { useSession } from '../lib/session';
import { Attachments } from './Attachments';
import { Updates } from './Updates';
import { TaskRow } from './TaskRow';
import { DateField, EditableText, PersonSelect } from './ui';

const STATUSES: { v: TaskStatus; label: string }[] = [
  { v: 'todo', label: 'To do' },
  { v: 'doing', label: 'Doing' },
  { v: 'blocked', label: 'Blocked' },
  { v: 'done', label: 'Done' },
];
const PRIORITY = ['None', 'Low', 'Medium', 'High'];

/** A sheet that slides in from the right (from the bottom on a phone) with everything about one task. */
export function TaskPanel({
  task,
  subtasks,
  people,
  canEdit,
  canAdd,
  onChange,
  onAddSubtask,
  onDelete,
  onOpen,
  onClose,
}: {
  task: Task;
  subtasks: Task[];
  people: Profile[];
  canEdit: boolean;
  canAdd: boolean;
  onChange: (t: Task, patch: Partial<Task>) => void;
  onAddSubtask: (title: string) => Promise<void>;
  onDelete: (t: Task) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { me } = useSession();
  const [newSub, setNewSub] = useState('');
  const editable = canEdit || task.assignee_id === me?.id;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!newSub.trim()) return;
    await onAddSubtask(newSub.trim());
    setNewSub('');
  }

  const done = subtasks.filter((s) => s.status === 'done').length;

  return (
    <div className="sheet-backdrop" onMouseDown={onClose}>
      <aside className="sheet" role="dialog" aria-label={task.title} onMouseDown={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <button className="link-button" onClick={onClose}>
            Close
          </button>
          {canEdit && (
            <button className="link-button quiet" onClick={() => onDelete(task)}>
              Delete task
            </button>
          )}
        </header>

        <EditableText className="sheet-title" value={task.title} onSave={(v) => v && onChange(task, { title: v })} disabled={!editable} />

        <div className="segmented" role="radiogroup" aria-label="Status">
          {STATUSES.map((s) => (
            <button
              key={s.v}
              role="radio"
              aria-checked={task.status === s.v}
              className={`${task.status === s.v ? 'on' : ''} seg-${s.v}`}
              disabled={!editable}
              onClick={() => onChange(task, { status: s.v })}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="sheet-facts">
          <label>
            <span>Owner</span>
            <PersonSelect people={people} value={task.assignee_id} onChange={(id) => onChange(task, { assignee_id: id })} disabled={!canEdit} />
          </label>
          <label>
            <span>Due</span>
            <DateField value={task.due_date} onSave={(v) => onChange(task, { due_date: v })} disabled={!editable} />
          </label>
          <label>
            <span>Priority</span>
            <select className="select" value={task.priority} disabled={!editable} onChange={(e) => onChange(task, { priority: Number(e.target.value) })}>
              {PRIORITY.map((p, i) => (
                <option key={p} value={i}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="sheet-notes">
          <EditableText value={task.notes} onSave={(v) => onChange(task, { notes: v || null })} disabled={!editable} placeholder="Add notes" multiline />
        </div>

        <section>
          <h3 className="sheet-h">
            Subtasks {subtasks.length > 0 && <span className="count">{done}/{subtasks.length}</span>}
          </h3>
          {subtasks.length > 0 && (
            <div className="progress" aria-hidden>
              <span style={{ width: `${(done / subtasks.length) * 100}%` }} />
            </div>
          )}
          <div className="card list">
            {subtasks.map((s) => (
              <TaskRow key={s.id} task={s} people={people} canEdit={canEdit || s.assignee_id === me?.id} onChange={(p) => onChange(s, p)} onOpen={() => onOpen(s.id)} compact />
            ))}
            {(canAdd || task.assignee_id === me?.id) && (
              <form className="task add-task" onSubmit={add}>
                <span className="check ghost">+</span>
                <input value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="Add a subtask" />
              </form>
            )}
          </div>
        </section>

        <section>
          <h3 className="sheet-h">Files</h3>
          <Attachments projectId={task.project_id} taskId={task.id} />
        </section>

        <section>
          <h3 className="sheet-h">Updates</h3>
          <Updates projectId={task.project_id} taskId={task.id} />
        </section>
      </aside>
    </div>
  );
}
