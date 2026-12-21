import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Notification, Project, Task } from '../lib/types';
import { relativeTime, shortDate, todayISO } from '../lib/format';
import { countdown, daysBetween, nextMilestone } from '../lib/phases';
import { Runway } from '../components/Runway';
import { toast } from '../components/ui';

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

function dueLabel(iso: string | null, today: string): string {
  if (!iso) return '';
  const d = daysBetween(today, iso);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d > 1 && d < 7) return WEEKDAY.format(new Date(iso + 'T12:00:00'));
  return shortDate(iso);
}

/** Home: where every job stands on one runway, what needs you, and your next tasks. */
export function Today() {
  const { me } = useSession();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [mine, setMine] = useState<Task[] | null>(null);
  const [mentions, setMentions] = useState<Notification[]>([]);
  const today = todayISO();

  useEffect(() => {
    supabase
      .from('projects')
      .select('*, clients(id,name)')
      .not('status', 'in', '(complete,on_hold)')
      .then(({ data }) => setProjects((data as Project[]) ?? []));
  }, []);

  useEffect(() => {
    if (!me) return;
    supabase
      .from('tasks')
      .select('*, projects(name)')
      .eq('assignee_id', me.id)
      .neq('status', 'done')
      .order('due_date', { ascending: true, nullsFirst: false })
      .limit(200)
      .then(({ data }) => setMine((data as Task[]) ?? []));
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', me.id)
      .eq('kind', 'mention')
      .is('read_at', null)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data }) => setMentions((data as Notification[]) ?? []));
  }, [me]);

  const urgent = useMemo(() => (mine ?? []).filter((t) => t.status === 'blocked' || (t.due_date && t.due_date < today)), [mine, today]);
  const next = useMemo(() => (mine ?? []).filter((t) => !urgent.includes(t)).slice(0, 6), [mine, urgent]);

  const soonest = useMemo(() => {
    const list = (projects ?? []).map((p) => ({ p, m: nextMilestone(p, today) })).filter((x) => x.m);
    list.sort((a, b) => a.m!.date.localeCompare(b.m!.date));
    return list[0];
  }, [projects, today]);

  async function complete(t: Task) {
    setMine((ts) => ts?.filter((x) => x.id !== t.id) ?? null);
    const { error } = await supabase.from('tasks').update({ status: 'done' }).eq('id', t.id);
    if (error) {
      setMine((ts) => (ts ? [t, ...ts] : ts));
      return toast("Couldn't save that");
    }
    toast('Done', {
      label: 'Undo',
      run: async () => {
        await supabase.from('tasks').update({ status: t.status }).eq('id', t.id);
        setMine((ts) => (ts ? [t, ...ts].sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')) : ts));
      },
    });
  }

  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = me?.full_name?.split(' ')[0];
  const running = projects?.length ?? 0;
  const needCount = urgent.length + mentions.length;

  const summary = [
    projects ? `${running} ${running === 1 ? 'job' : 'jobs'} running.` : '',
    soonest ? `Next up: ${soonest.p.name.split(/[:—–]/)[0].trim()} ${{ load_in: 'load-in', show: 'show', strike: 'strike' }[soonest.m!.key]} ${countdown(soonest.m!.date, today)}.` : '',
    mine ? (needCount === 0 ? 'Nothing needs you right now.' : `${needCount} ${needCount === 1 ? 'thing needs' : 'things need'} you.`) : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="page wide today">
      <header className="page-header">
        <div>
          <div className="eyebrow">{DAY.format(new Date())}</div>
          <h1>
            {hello}
            {first ? `, ${first}` : ''}
          </h1>
          <p className="subtitle">{summary}</p>
        </div>
        <div className="header-actions">
          <Link className="button" to="/projects?new=1">
            New project
          </Link>
        </div>
      </header>

      <section className="today-section">
        <div className="section-head">
          <h2>Runway</h2>
          <Link to="/schedule" className="small">
            Full schedule
          </Link>
        </div>
        {projects ? <Runway projects={projects} /> : <div className="runway card skeleton" />}
      </section>

      <div className="today-cols">
        <section className="today-section">
          <div className="section-head">
            <h2>
              Needs you {needCount > 0 && <span className="late-count">{needCount}</span>}
            </h2>
          </div>
          <div className="card list">
            {mine && needCount === 0 && <div className="row-empty muted">You're clear. Nothing overdue, blocked or waiting on you.</div>}
            {urgent.map((t) => (
              <button key={t.id} className="need-row" onClick={() => navigate(`/projects/${t.project_id}?task=${t.id}`)}>
                <span className="need-dot late" />
                <span className="need-main">
                  <span className="need-title">{t.title}</span>
                  <span className="need-sub">{t.projects?.name}</span>
                </span>
                <span className="need-tag late">{t.status === 'blocked' ? 'Blocked' : `${daysBetween(t.due_date!, today)}d late`}</span>
              </button>
            ))}
            {mentions.map((n) => (
              <button key={n.id} className="need-row" onClick={() => navigate(n.project_id ? `/projects/${n.project_id}${n.task_id ? `?task=${n.task_id}` : ''}` : '/inbox')}>
                <span className="need-dot" />
                <span className="need-main">
                  <span className="need-title">{n.title}</span>
                  {n.body && <span className="need-sub">{n.body}</span>}
                </span>
                <span className="need-tag">{relativeTime(n.created_at)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="today-section">
          <div className="section-head">
            <h2>Your next tasks</h2>
            <Link to="/my-tasks" className="small">
              All my tasks
            </Link>
          </div>
          <div className="card list">
            {mine && next.length === 0 && <div className="row-empty muted">No upcoming tasks assigned to you.</div>}
            {next.map((t) => (
              <div key={t.id} className="next-row">
                <button className="check" aria-label={`Mark "${t.title}" done`} onClick={() => complete(t)} />
                <button className="need-main as-link" onClick={() => navigate(`/projects/${t.project_id}?task=${t.id}`)}>
                  <span className="need-title">{t.title}</span>
                  <span className="need-sub">{t.projects?.name}</span>
                </button>
                <span className={`next-due ${t.due_date === today ? 'today' : ''}`}>{dueLabel(t.due_date, today)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
