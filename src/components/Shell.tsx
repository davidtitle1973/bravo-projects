import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { displayName } from '../lib/format';
import { ROLE_LABEL } from '../lib/types';
import { Avatar, Modal, toast } from './ui';
import { useUnread } from '../lib/inbox';
import type { Project } from '../lib/types';
import { todayISO } from '../lib/format';
import { nextMilestone } from '../lib/phases';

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
          <span>Bravo Projects</span>
        </div>
        <button className="find-button" onClick={() => setFinder(true)}>
          <span>Search or jump to…</span>
          <kbd>⌘K</kbd>
        </button>
        <nav>
          <NavLink to="/" end>
            <Icon d="M8 4.5V8l2.5 1.5M14 8A6 6 0 112 8a6 6 0 0112 0z" />
            Today
          </NavLink>
          <NavLink to="/my-tasks">
            <Icon d="M5.5 8l2 2 3-4M5 2.5h6A2.5 2.5 0 0113.5 5v6a2.5 2.5 0 01-2.5 2.5H5A2.5 2.5 0 012.5 11V5A2.5 2.5 0 015 2.5z" />
            <span className="nav-long">My tasks</span>
            <span className="nav-short">Tasks</span>
          </NavLink>
          <NavLink to="/inbox" className="nav-inbox">
            <Icon d="M2.5 9.5h3l1 2h3l1-2h3M4.5 3h7a2 2 0 012 2v6a2 2 0 01-2 2h-7a2 2 0 01-2-2V5a2 2 0 012-2z" />
            Inbox
            {unread > 0 && <span className="badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <NavLink to="/projects">
            <Icon d="M3.5 3h9a1 1 0 011 1v1a1 1 0 01-1 1h-9a1 1 0 01-1-1V4a1 1 0 011-1zM3.5 7.5h9a1 1 0 011 1v1a1 1 0 01-1 1h-9a1 1 0 01-1-1v-1a1 1 0 011-1zM2.5 13h7" />
            Projects
          </NavLink>
          <NavLink to="/schedule">
            <Icon d="M2.5 6.5h11M5.5 2v3M10.5 2v3M4.5 3.5h7a2 2 0 012 2v6a2 2 0 01-2 2h-7a2 2 0 01-2-2v-6a2 2 0 012-2z" />
            Schedule
          </NavLink>
          {me && me.role !== 'freelancer' && (
            <NavLink to="/overview" className="nav-desktop">
              <Icon d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5" />
              Overview
            </NavLink>
          )}
          {can('managePeople') && (
            <NavLink to="/people" className="nav-desktop">
              <Icon d="M6 8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM1.5 13c.5-2.5 2.3-3.5 4.5-3.5s4 1 4.5 3.5M11 4a2 2 0 010 4M12.5 10c1 .5 1.8 1.5 2 3" />
              People
            </NavLink>
          )}
        </nav>
        {me && me.role !== 'freelancer' && <ActiveJobs />}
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

function Icon({ d }: { d: string }) {
  return (
    <svg className="nav-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Running jobs in the sidebar, soonest first, so any job is one click away. */
function ActiveJobs() {
  const [jobs, setJobs] = useState<Project[]>([]);
  const location = useLocation();
  useEffect(() => {
    supabase
      .from('projects')
      .select('*')
      .not('status', 'in', '(complete,on_hold)')
      .then(({ data }) => {
        const today = todayISO();
        const list = ((data as Project[]) ?? []).map((p) => ({ p, d: nextMilestone(p, today)?.date ?? '9999' }));
        list.sort((a, b) => a.d.localeCompare(b.d) || a.p.name.localeCompare(b.p.name));
        setJobs(list.map((x) => x.p).slice(0, 10));
      });
  }, [location.pathname]);
  if (jobs.length === 0) return null;
  return (
    <div className="active-jobs">
      <div className="sidebar-label">Active jobs</div>
      {jobs.map((p) => (
        <NavLink key={p.id} to={`/projects/${p.id}`} className="job-link" title={p.name}>
          <span className={`dot status-${p.status}`} />
          <span className="job-name">{p.name}</span>
        </NavLink>
      ))}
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
