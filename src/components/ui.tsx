import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Profile, ProjectStatus } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { displayName, initials } from '../lib/format';

export function Avatar({ person, size = 24 }: { person?: Profile | null; size?: number }) {
  if (person?.avatar_url) {
    return <img className="avatar" src={person.avatar_url} alt="" width={size} height={size} referrerPolicy="no-referrer" />;
  }
  return (
    <span className="avatar avatar-initials" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {person ? initials(person.full_name, person.email) : ''}
    </span>
  );
}

export function StatusPill({ status }: { status: ProjectStatus }) {
  return <span className={`pill pill-${status}`}>{STATUS_LABEL[status]}</span>;
}

/** Text that turns into an input on click; saves on Enter or blur, Escape cancels. */
export function EditableText({
  value,
  onSave,
  placeholder,
  disabled,
  className,
  multiline,
}: {
  value: string | null;
  onSave: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  multiline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => setDraft(value ?? ''), [value]);
  useEffect(() => {
    if (editing) ref.current?.focus();
  }, [editing]);

  if (!editing || disabled) {
    return (
      <span
        className={`editable ${disabled ? 'is-disabled' : ''} ${value ? '' : 'is-empty'} ${className ?? ''}`}
        onClick={() => !disabled && setEditing(true)}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => e.key === 'Enter' && !disabled && setEditing(true)}
      >
        {value || placeholder || 'Add'}
      </span>
    );
  }

  const commit = () => {
    setEditing(false);
    if (draft.trim() !== (value ?? '')) onSave(draft.trim());
  };
  const props = {
    ref,
    value: draft,
    className: `editable-input ${className ?? ''}`,
    onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
        e.preventDefault();
        commit();
      }
      if (e.key === 'Escape') {
        setDraft(value ?? '');
        setEditing(false);
      }
    },
  };
  return multiline ? <textarea rows={3} {...props} /> : <input {...props} />;
}

export function DateField({
  value,
  onSave,
  disabled,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
  disabled?: boolean;
}) {
  return (
    <input
      type="date"
      className="date-input"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onSave(e.target.value || null)}
    />
  );
}

export function PersonSelect({
  people,
  value,
  onChange,
  disabled,
  placeholder = 'Unassigned',
}: {
  people: Profile[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <select className="select" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{placeholder}</option>
      {people
        .filter((p) => p.active)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {displayName(p)}
          </option>
        ))}
    </select>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="empty-body">{children}</p>}
    </div>
  );
}

let toastTimer: number | undefined;
export function toast(message: string, action?: { label: string; run: () => void }) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => {
      el?.classList.remove('show');
      action.run();
    };
    el.appendChild(b);
  }
  el.classList.toggle('has-action', !!action);
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el?.classList.remove('show'), action ? 5000 : 2600);
}
