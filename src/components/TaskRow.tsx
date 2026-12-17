import { Link } from 'react-router-dom';
import type { Profile, Task } from '../lib/types';
import { shortDate, todayISO } from '../lib/format';
import { Avatar, PersonSelect } from './ui';

export function TaskRow({
  task,
  people,
  canEdit,
  showProject,
  onChange,
  onOpen,
  subCount,
  compact,
}: {
  task: Task;
  people: Profile[];
  canEdit: boolean;
  showProject?: boolean;
  onChange: (patch: Partial<Task>) => void;
  onOpen?: () => void;
  subCount?: { done: number; total: number };
  compact?: boolean;
}) {
  const done = task.status === 'done';
  const late = !done && task.due_date !== null && task.due_date < todayISO();
  const assignee = people.find((p) => p.id === task.assignee_id);

  return (
    <div className={`task ${done ? 'is-done' : ''} ${compact ? 'compact' : ''}`}>
      <button
        className={`check ${done ? 'checked' : ''}`}
        aria-label={done ? 'Mark not done' : 'Mark done'}
        onClick={() => onChange({ status: done ? 'todo' : 'done' })}
      >
        {done && (
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <div className="task-main">
        {onOpen ? (
          <button className="task-title as-link" onClick={onOpen}>
            {task.title}
          </button>
        ) : (
          <span className="task-title">{task.title}</span>
        )}
        {showProject && task.projects && (
          <Link className="task-project" to={`/projects/${task.project_id}`}>
            {task.projects.name}
          </Link>
        )}
      </div>
      {subCount && subCount.total > 0 && (
        <span className={`sub-count ${subCount.done === subCount.total ? 'all' : ''}`} title="Subtasks done">
          {subCount.done}/{subCount.total}
        </span>
      )}
      {task.status === 'blocked' && <span className="pill pill-blocked">Blocked</span>}
      {task.status === 'doing' && !compact && <span className="pill pill-doing">Doing</span>}
      {canEdit ? (
        <>
          <input
            type="date"
            className={`date-input compact ${late ? 'late' : ''}`}
            value={task.due_date ?? ''}
            onChange={(e) => onChange({ due_date: e.target.value || null })}
          />
          <PersonSelect people={people} value={task.assignee_id} onChange={(id) => onChange({ assignee_id: id })} />
        </>
      ) : (
        <>
          <span className={`task-due ${late ? 'late' : ''}`}>{shortDate(task.due_date)}</span>
          <Avatar person={assignee} size={22} />
        </>
      )}
    </div>
  );
}
