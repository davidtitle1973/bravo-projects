import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Project, ProjectStatus, Task } from '../lib/types';
import { STATUS_LABEL, STATUS_ORDER } from '../lib/types';
import { addDays, dateRange, displayName, shortDate, todayISO } from '../lib/format';
import { Avatar } from '../components/ui';

/** One calm page that answers: what's on, what's stuck, who's overloaded, what's missing. No money. */
export function Overview() {
  const { people } = useSession();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);

  useEffect(() => {
    supabase.from('projects').select('*, clients(id,name)').neq('status', 'complete').then(({ data }) => setProjects((data as Project[]) ?? []));
    supabase
      .from('tasks')
      .select('*, projects(name)')
      .neq('status', 'done')
      .limit(5000)
      .then(({ data }) => setTasks((data as Task[]) ?? []));
  }, []);

  const today = todayISO();
  const in30 = addDays(today, 30);

  const counts = useMemo(() => {
    const m = new Map<ProjectStatus, number>();
    for (const p of projects ?? []) m.set(p.status, (m.get(p.status) ?? 0) + 1);
    return m;
  }, [projects]);

  const upcoming = useMemo(
    () =>
      (projects ?? [])
        .filter((p) => {
          const s = p.load_in_date ?? p.show_start;
          const e = p.show_end ?? p.show_start ?? s;
          return s && e && e >= today && s <= in30;
        })
        .sort((a, b) => (a.load_in_date ?? a.show_start ?? '').localeCompare(b.load_in_date ?? b.show_start ?? '')),
    [projects, today, in30],
  );

  const overdue = (tasks ?? []).filter((t) => t.due_date && t.due_date < today);
  const blocked = (tasks ?? []).filter((t) => t.status === 'blocked');
  const dueWeek = (tasks ?? []).filter((t) => t.due_date && t.due_date >= today && t.due_date <= addDays(today, 7));

  const load = useMemo(() => {
    const m = new Map<string, { open: number; overdue: number; week: number }>();
    for (const t of tasks ?? []) {
      if (!t.assignee_id) continue;
      const r = m.get(t.assignee_id) ?? { open: 0, overdue: 0, week: 0 };
      r.open++;
      if (t.due_date && t.due_date < today) r.overdue++;
      else if (t.due_date && t.due_date <= addDays(today, 7)) r.week++;
      m.set(t.assignee_id, r);
    }
    return [...m.entries()].map(([id, r]) => ({ person: people.find((p) => p.id === id), ...r })).filter((r) => r.person).sort((a, b) => b.open - a.open);
  }, [tasks, people, today]);
  const maxOpen = Math.max(1, ...load.map((l) => l.open));
  const unassigned = (tasks ?? []).filter((t) => !t.assignee_id).length;

  const gaps = useMemo(
    () =>
      (projects ?? [])
        .map((p) => ({
          p,
          missing: [!p.producer_id && 'producer', !p.show_start && 'show date', !p.client_id && 'client', p.status !== 'booked' && !p.drive_folder_url && 'Drive folder'].filter(Boolean) as string[],
        }))
        .filter((g) => g.missing.length > 0),
    [projects],
  );

  if (!projects || !tasks) return <div className="page" />;

  return (
    <div className="page wide overview">
      <header className="page-header">
        <div>
          <h1>Overview</h1>
          <p className="subtitle">What's on, what's stuck and who's stretched, across every open job.</p>
        </div>
        <div className="header-actions">
          <Link className="link-button" to="/automations">
            Automations
          </Link>
        </div>
      </header>

      <div className="stats">
        {STATUS_ORDER.filter((s) => s !== 'complete').map((s) => (
          <Link key={s} to="/projects" className={`stat card status-${s}`}>
            <span className="stat-n">{counts.get(s) ?? 0}</span>
            <span className="stat-l">
              <span className="dot" /> {STATUS_LABEL[s]}
            </span>
          </Link>
        ))}
      </div>

      <div className="stats three">
        <div className={`stat card ${overdue.length ? 'alert' : ''}`}>
          <span className="stat-n">{overdue.length}</span>
          <span className="stat-l">Overdue tasks</span>
        </div>
        <div className={`stat card ${blocked.length ? 'alert' : ''}`}>
          <span className="stat-n">{blocked.length}</span>
          <span className="stat-l">Blocked</span>
        </div>
        <div className="stat card">
          <span className="stat-n">{dueWeek.length}</span>
          <span className="stat-l">Due in the next 7 days</span>
        </div>
      </div>

      <div className="ov-grid">
        <section>
          <h3>Next 30 days</h3>
          <div className="card list">
            {upcoming.length === 0 && <div className="task muted">Nothing on site in the next 30 days.</div>}
            {upcoming.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="project-row">
                <span className={`dot status-${p.status}`} />
                <div className="project-main">
                  <span className="project-name">{p.name}</span>
                  <span className="muted small">
                    {[p.load_in_date && `Load-in ${shortDate(p.load_in_date)}`, p.show_start && `Show ${dateRange(p.show_start, p.show_end)}`, p.venue || p.city].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section>
          <h3>Needs attention</h3>
          <div className="card list">
            {blocked.length + overdue.length === 0 && <div className="task muted">Nothing blocked or overdue.</div>}
            {[...blocked, ...overdue.filter((t) => t.status !== 'blocked')].slice(0, 12).map((t) => {
              const who = people.find((p) => p.id === t.assignee_id);
              return (
                <Link key={t.id} to={`/projects/${t.project_id}?task=${t.id}`} className="project-row">
                  <div className="project-main">
                    <span className="project-name">{t.title}</span>
                    <span className="muted small">{t.projects?.name}</span>
                  </div>
                  {t.status === 'blocked' ? <span className="pill pill-blocked">Blocked</span> : <span className="late small">{shortDate(t.due_date)}</span>}
                  <Avatar person={who} size={22} />
                </Link>
              );
            })}
          </div>
        </section>

        <section>
          <h3>Workload</h3>
          <div className="card list">
            {load.length === 0 && <div className="task muted">No assigned open tasks.</div>}
            {load.map((l) => (
              <div key={l.person!.id} className="load-row">
                <Avatar person={l.person} size={26} />
                <span className="load-name">{displayName(l.person)}</span>
                <span className="load-bar" title={`${l.open} open · ${l.week} due this week · ${l.overdue} overdue`}>
                  <span className="seg over" style={{ width: `${(l.overdue / maxOpen) * 100}%` }} />
                  <span className="seg week" style={{ width: `${(l.week / maxOpen) * 100}%` }} />
                  <span className="seg rest" style={{ width: `${((l.open - l.overdue - l.week) / maxOpen) * 100}%` }} />
                </span>
                <span className="load-n">{l.open}</span>
              </div>
            ))}
            {unassigned > 0 && <div className="task muted small">{unassigned} open tasks have no owner.</div>}
          </div>
          <p className="tl-legend muted small">
            <span className="tl-key" style={{ background: 'var(--red)' }} /> Overdue <span className="tl-key" style={{ background: 'var(--accent)' }} /> Due this week <span className="tl-key" style={{ background: 'var(--line-strong)' }} /> Later
          </p>
        </section>

        <section>
          <h3>Missing details</h3>
          <div className="card list">
            {gaps.length === 0 && <div className="task muted">Every open job has a producer, client, show date and Drive folder.</div>}
            {gaps.slice(0, 12).map(({ p, missing }) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="project-row">
                <div className="project-main">
                  <span className="project-name">{p.name}</span>
                  <span className="muted small">No {missing.join(', no ')}</span>
                </div>
              </Link>
            ))}
            {gaps.length > 12 && <div className="task muted small">and {gaps.length - 12} more</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
