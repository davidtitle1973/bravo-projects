import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { displayName } from '../lib/format';
import { ROLE_LABEL } from '../lib/types';
import { Avatar, Modal, toast } from './ui';
import { useUnread } from '../lib/inbox';

export function Shell({ children }: { children: ReactNode }) {
  const { me, can, refreshPeople } = useSession();
  const [settings, setSettings] = useState(false);
  const [finder, setFinder] = useState(false);
  const unread = useUnread();

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setFinder((v) => !v);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/bravo-logo.png" alt="" width={22} height={22} />
          <span>Projects</span>
        </div>
        <button className="find-button" onClick={() => setFinder(true)}>
          <span>Find</span>
          <kbd>⌘K</kbd>
        </button>
        <nav>
          <NavLink to="/" end>
            My Work
          </NavLink>
          {me && me.role !== 'freelancer' && <NavLink to="/overview">Overview</NavLink>}
          <NavLink to="/inbox" className="nav-inbox">
            Inbox
            {unread > 0 && <span className="badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <NavLink to="/projects">Projects</NavLink>
          <NavLink to="/schedule">Schedule</NavLink>
          {can('managePeople') && <NavLink to="/people">People</NavLink>}
        </nav>
        <div className="me">
          <button className="me-button" onClick={() => setSettings(true)} aria-label="Your settings">
            <Avatar person={me} size={28} />
          </button>
          <div className="me-text" onClick={() => setSettings(true)}>
            <div className="me-name">{displayName(me)}</div>
            <div className="me-role">{me ? ROLE_LABEL[me.role] : ''}</div>
          </div>
          <button className="link-button" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
      {finder && <Finder onClose={() => setFinder(false)} />}
      {settings && me && (
        <Modal title="Notifications" onClose={() => setSettings(false)}>
          <p className="muted small">Mentions, new assignments, updates on your tasks, and tasks due tomorrow or overdue. Anything you've already seen in the Inbox isn't sent again.</p>
          <div className="settings-list">
            <Toggle
              label="Email"
              detail={me.email}
              on={me.notify_email !== false}
              onChange={async (v) => {
                const { error } = await supabase.from('profiles').update({ notify_email: v }).eq('id', me.id);
                if (error) return toast("Couldn't save that");
                await refreshPeople();
              }}
            />
            <Toggle
              label="Slack"
              detail={me.slack_user_id ? 'Direct message from the Bravo Projects app' : 'Connects automatically once Slack is set up'}
              on={me.notify_slack !== false}
              onChange={async (v) => {
                const { error } = await supabase.from('profiles').update({ notify_slack: v }).eq('id', me.id);
                if (error) return toast("Couldn't save that");
                await refreshPeople();
              }}
            />
          </div>
          <div className="form-actions">
            <button className="button" onClick={() => setSettings(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Toggle({ label, detail, on, onChange }: { label: string; detail: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting">
      <span className="setting-main">
        <span>{label}</span>
        <span className="muted small">{detail}</span>
      </span>
      <input type="checkbox" className="switch" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Finder({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ id: string; name: string }[]>([]);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    const t = setTimeout(async () => {
      let query = supabase.from('projects').select('id,name').order('updated_at', { ascending: false }).limit(8);
      if (q.trim()) query = query.ilike('name', `%${q.trim()}%`);
      const { data } = await query;
      setResults(data ?? []);
      setActive(0);
    }, 120);
    return () => clearTimeout(t);
  }, [q]);

  const go = (id: string) => {
    navigate(`/projects/${id}`);
    onClose();
  };

  return (
    <div className="modal-backdrop finder-backdrop" onMouseDown={onClose}>
      <div className="finder" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          placeholder="Find a project"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, results.length - 1));
            if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
            if (e.key === 'Enter' && results[active]) go(results[active].id);
          }}
        />
        <ul>
          {results.map((r, i) => (
            <li key={r.id} className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onClick={() => go(r.id)}>
              {r.name}
            </li>
          ))}
          {results.length === 0 && <li className="muted">No projects found</li>}
        </ul>
      </div>
    </div>
  );
}
