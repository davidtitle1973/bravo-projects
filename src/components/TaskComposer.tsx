import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Profile, Project, TaskStatus } from '../lib/types';
import { displayName, shortDate, todayISO } from '../lib/format';
import { Avatar } from './ui';

export interface NewTask {
  title: string;
  assignee_id: string | null;
  due_date: string | null;
  status: TaskStatus;
  priority: number;
  notes: string | null;
  subtasks: string[];
}

const PRIORITY = ['None', 'Low', 'Medium', 'High'];
const STATUS: { v: TaskStatus; label: string }[] = [
  { v: 'todo', label: 'To do' },
  { v: 'doing', label: 'Doing' },
  { v: 'blocked', label: 'Blocked' },
];

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
function nextMonday(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(iso, ((8 - dow) % 7) || 7);
}

const blank = (): Omit<NewTask, 'title'> => ({ assignee_id: null, due_date: null, status: 'todo', priority: 0, notes: null, subtasks: [] });

/**
 * "Add a task" that grows into a full form only as you need it: type a title, then set owner,
 * due date, priority, status, notes and subtasks with chips before pressing Return.
 */
export function TaskComposer({
  project,
  people,
  team,
  onAdd,
}: {
  project: Pick<Project, 'load_in_date' | 'show_start' | 'strike_date'>;
  people: Profile[];
  /** People on this project, listed first in the owner menu. */
  team: string[];
  onAdd: (t: NewTask) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('');
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState<null | 'owner' | 'due' | 'priority' | 'status'>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [showSubs, setShowSubs] = useState(false);
  const [subsText, setSubsText] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const expanded = focused || !!title || open !== null || showNotes || showSubs;
  const today = todayISO();

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('.composer-pop')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const h = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.composer-pop, .composer-chip')) setOpen(null);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  function reset() {
    setTitle('');
    setF(blank());
    setShowNotes(false);
    setShowSubs(false);
    setSubsText('');
    setOpen(null);
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const subtasks = subsText.split('\n').map((s) => s.replace(/^[-•*\s]+/, '').trim()).filter(Boolean);
    const ok = await onAdd({ ...f, title: title.trim(), notes: f.notes?.trim() || null, subtasks });
    setBusy(false);
    if (ok) {
      reset();
      input.current?.focus();
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (open) setOpen(null);
      else if (title || showNotes || showSubs) reset();
      else input.current?.blur();
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
  }

  const owner = people.find((p) => p.id === f.assignee_id);
  const ordered = [
    ...people.filter((p) => p.active && team.includes(p.id)),
    ...people.filter((p) => p.active && !team.includes(p.id)),
  ];
  const dueChoices: { label: string; v: string }[] = [
    { label: 'Today', v: today },
    { label: 'Tomorrow', v: addDays(today, 1) },
    { label: 'Next Monday', v: nextMonday(today) },
    { label: 'In a week', v: addDays(today, 7) },
    ...(project.load_in_date ? [{ label: 'Day before load-in', v: addDays(project.load_in_date, -1) }, { label: 'Load-in', v: project.load_in_date }] : []),
    ...(project.show_start ? [{ label: 'Show day', v: project.show_start }] : []),
    ...(project.strike_date ? [{ label: 'Strike', v: project.strike_date }] : []),
  ];
  const dueMatch = dueChoices.find((c) => c.v === f.due_date);
  const dueLabel = !f.due_date ? 'Due date' : dueMatch && dueMatch.label.length <= 8 ? dueMatch.label : dueMatch ? `${dueMatch.label} · ${shortDate(f.due_date)}` : shortDate(f.due_date);

  return (
    <form
      ref={root}
      className={`composer ${expanded ? 'is-open' : ''}`}
      onSubmit={submit}
      onKeyDown={onKey}
      onFocus={() => setFocused(true)}
      onBlur={(e) => !root.current?.contains(e.relatedTarget as Node) && setFocused(false)}
    >
      <div className="task add-task">
        <span className="check ghost">+</span>
        <input ref={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task" aria-label="New task title" />
        {expanded && (
          <button className="button primary small" type="submit" disabled={!title.trim() || busy}>
            Add
          </button>
        )}
      </div>

      {expanded && (
        <div className="composer-body">
          <div className="composer-chips">
            <Chip label="Owner" on={!!owner} active={open === 'owner'} onClick={() => setOpen(open === 'owner' ? null : 'owner')} onClear={() => setF({ ...f, assignee_id: null })}>
              {owner ? (<><Avatar person={owner} size={16} /> {displayName(owner)}</>) : 'Owner'}
            </Chip>
            <Chip label="Due date" on={!!f.due_date} active={open === 'due'} onClick={() => setOpen(open === 'due' ? null : 'due')} onClear={() => setF({ ...f, due_date: null })}>
              {dueLabel}
            </Chip>
            <Chip label="Priority" on={f.priority > 0} active={open === 'priority'} onClick={() => setOpen(open === 'priority' ? null : 'priority')} onClear={() => setF({ ...f, priority: 0 })}>
              {f.priority > 0 ? <><span className={`prio prio-${f.priority}`} /> {PRIORITY[f.priority]}</> : 'Priority'}
            </Chip>
            <Chip label="Status" on={f.status !== 'todo'} active={open === 'status'} onClick={() => setOpen(open === 'status' ? null : 'status')} onClear={() => setF({ ...f, status: 'todo' })}>
              {f.status === 'todo' ? 'Status' : STATUS.find((s) => s.v === f.status)?.label}
            </Chip>
            <Chip label="Notes" on={showNotes} onClick={() => setShowNotes(!showNotes)}>Notes</Chip>
            <Chip label="Subtasks" on={showSubs} onClick={() => setShowSubs(!showSubs)}>Subtasks</Chip>
            <span className="composer-hint muted small">
              <kbd>Return</kbd> to add · <kbd>Esc</kbd> to clear
            </span>
          </div>

          {open === 'owner' && (
            <div className="composer-pop" role="listbox" aria-label="Owner">
              <button type="button" className={!f.assignee_id ? 'on' : ''} onClick={() => (setF({ ...f, assignee_id: null }), setOpen(null))}>
                <span className="avatar-blank" /> No owner
              </button>
              {ordered.map((p, i) => (
                <button type="button" key={p.id} className={`${f.assignee_id === p.id ? 'on' : ''} ${i > 0 && team.includes(ordered[i - 1].id) && !team.includes(p.id) ? 'sep' : ''}`} onClick={() => (setF({ ...f, assignee_id: p.id }), setOpen(null))}>
                  <Avatar person={p} size={20} /> {displayName(p)}
                  {team.includes(p.id) && <span className="muted small">On this job</span>}
                </button>
              ))}
            </div>
          )}
          {open === 'due' && (
            <div className="composer-pop" role="listbox" aria-label="Due date">
              {dueChoices.map((c) => (
                <button type="button" key={c.label} className={f.due_date === c.v ? 'on' : ''} onClick={() => (setF({ ...f, due_date: c.v }), setOpen(null))}>
                  {c.label}
                  <span className="muted small">{shortDate(c.v)}</span>
                </button>
              ))}
              <label className="composer-pick">
                Pick a date
                <input type="date" className="date-input" value={f.due_date ?? ''} onChange={(e) => (setF({ ...f, due_date: e.target.value || null }), setOpen(null))} />
              </label>
            </div>
          )}
          {open === 'priority' && (
            <div className="composer-pop" role="listbox" aria-label="Priority">
              {PRIORITY.map((p, i) => (
                <button type="button" key={p} className={f.priority === i ? 'on' : ''} onClick={() => (setF({ ...f, priority: i }), setOpen(null))}>
                  <span className={`prio prio-${i}`} /> {p}
                </button>
              ))}
            </div>
          )}
          {open === 'status' && (
            <div className="composer-pop" role="listbox" aria-label="Status">
              {STATUS.map((s) => (
                <button type="button" key={s.v} className={f.status === s.v ? 'on' : ''} onClick={() => (setF({ ...f, status: s.v }), setOpen(null))}>
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {showNotes && (
            <textarea className="composer-text" rows={3} autoFocus placeholder="Notes, links, specs…" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          )}
          {showSubs && (
            <textarea className="composer-text" rows={3} autoFocus={!showNotes} placeholder={'One subtask per line\nOrder prints\nConfirm delivery window'} value={subsText} onChange={(e) => setSubsText(e.target.value)} />
          )}
        </div>
      )}
    </form>
  );
}

function Chip({
  label,
  on,
  active,
  onClick,
  onClear,
  children,
}: {
  label: string;
  on: boolean;
  active?: boolean;
  onClick: () => void;
  onClear?: () => void;
  children: React.ReactNode;
}) {
  return (
    <span className={`composer-chip ${on ? 'set' : ''} ${active ? 'active' : ''}`}>
      <button type="button" aria-label={label} aria-expanded={active} onClick={onClick}>
        {children}
      </button>
      {on && onClear && (
        <button type="button" className="chip-x" aria-label={`Clear ${label.toLowerCase()}`} onClick={onClear}>
          ×
        </button>
      )}
    </span>
  );
}
