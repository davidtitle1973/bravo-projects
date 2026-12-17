import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Project, Task } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { addDays, displayName, shortDate, todayISO } from '../lib/format';
import { Empty, Modal, toast } from '../components/ui';

type View = 'timeline' | 'calendar';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 86400000;

function span(p: Project): [string, string] | null {
  const start = p.load_in_date ?? p.start_date ?? p.show_start;
  const end = p.strike_date ?? p.show_end ?? p.show_start ?? p.load_in_date;
  if (!start || !end) return null;
  return start <= end ? [start, end] : [end, start];
}
const days = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);
const firstOfMonth = (iso: string) => iso.slice(0, 8) + '01';
function addMonths(iso: string, n: number) {
  const [y, m] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

export function Schedule() {
  const { me, people, can } = useSession();
  const [view, setView] = useState<View>(() => (localStorage.getItem('schedule-view') as View) || 'timeline');
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [everyone, setEveryone] = useState(false);
  const [feed, setFeed] = useState(false);

  useEffect(() => localStorage.setItem('schedule-view', view), [view]);
  useEffect(() => {
    supabase
      .from('projects')
      .select('*, clients(id,name)')
      .neq('status', 'complete')
      .then(({ data }) => setProjects((data as Project[]) ?? []));
  }, []);
  useEffect(() => {
    if (!me) return;
    let q = supabase.from('tasks').select('*, projects(name)').not('due_date', 'is', null).neq('status', 'done').gte('due_date', addDays(todayISO(), -45)).limit(1000);
    if (!everyone) q = q.eq('assignee_id', me.id);
    q.then(({ data }) => setTasks((data as Task[]) ?? []));
  }, [me, everyone]);

  return (
    <div className="page wide">
      <header className="page-header">
        <div>
          <h1>Schedule</h1>
          <p className="subtitle">Every booked job on one timeline, with load-ins, show days and strikes.</p>
        </div>
        <div className="header-actions">
          <div className="segmented" role="tablist">
            <button className={view === 'timeline' ? 'on' : ''} onClick={() => setView('timeline')}>
              Timeline
            </button>
            <button className={view === 'calendar' ? 'on' : ''} onClick={() => setView('calendar')}>
              Calendar
            </button>
          </div>
          <button className="button" onClick={() => setFeed(true)}>
            Add to my calendar
          </button>
        </div>
      </header>
      {projects && projects.length === 0 && <Empty title="No open projects">Projects with dates appear here.</Empty>}
      {projects && view === 'timeline' && <Timeline projects={projects} />}
      {projects && view === 'calendar' && (
        <>
          {can('seeAllProjects') || me?.role === 'admin' || me?.role === 'producer' ? (
            <label className="toggle schedule-toggle">
              <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Show everyone's tasks
            </label>
          ) : null}
          <MonthCalendar projects={projects} tasks={tasks} people={people} everyone={everyone} />
        </>
      )}
      {feed && <FeedSheet onClose={() => setFeed(false)} />}
    </div>
  );
}

function Timeline({ projects }: { projects: Project[] }) {
  const today = todayISO();
  const start = addMonths(firstOfMonth(today), -1);
  const end = addMonths(start, 7);
  const total = days(start, end);
  const px = 7; // pixels per day
  const scroller = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () =>
      projects
        .map((p) => ({ p, s: span(p) }))
        .filter((r): r is { p: Project; s: [string, string] } => !!r.s && r.s[1] >= start && r.s[0] <= end)
        .sort((a, b) => a.s[0].localeCompare(b.s[0])),
    [projects, start, end],
  );
  const undated = projects.filter((p) => !span(p));

  useEffect(() => {
    scroller.current?.scrollTo({ left: Math.max(0, days(start, today) * px - 120) });
  }, [start, today]);

  const months: { label: string; left: number; width: number }[] = [];
  for (let m = start; m < end; m = addMonths(m, 1)) {
    const next = addMonths(m, 1);
    months.push({ label: `${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) !== today.slice(0, 4) ? ' ' + m.slice(0, 4) : ''}`, left: days(start, m) * px, width: days(m, next) * px });
  }
  const x = (iso: string) => Math.max(0, Math.min(total, days(start, iso))) * px;

  return (
    <>
      <div className="timeline card">
        <div className="tl-names">
          <div className="tl-head" />
          {rows.map(({ p }) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="tl-name" title={p.name}>
              <span className={`dot status-${p.status}`} />
              <span>{p.name}</span>
            </Link>
          ))}
        </div>
        <div className="tl-scroll" ref={scroller}>
          <div className="tl-canvas" style={{ width: total * px }}>
            <div className="tl-head">
              {months.map((m) => (
                <span key={m.label} className="tl-month" style={{ left: m.left, width: m.width }}>
                  {m.label}
                </span>
              ))}
            </div>
            {months.map((m) => (
              <span key={'g' + m.label} className="tl-grid" style={{ left: m.left }} />
            ))}
            <span className="tl-today" style={{ left: x(today) }} title={`Today, ${shortDate(today)}`} />
            {rows.map(({ p, s }) => {
              const showA = p.show_start;
              const showB = p.show_end && p.show_start && p.show_end >= p.show_start ? p.show_end : p.show_start;
              return (
                <div key={p.id} className="tl-row">
                  <Link
                    to={`/projects/${p.id}`}
                    className={`tl-bar status-${p.status}`}
                    style={{ left: x(s[0]), width: Math.max(px, x(s[1]) - x(s[0]) + px) }}
                    title={`${p.name}: ${shortDate(s[0])} – ${shortDate(s[1])} · ${STATUS_LABEL[p.status]}`}
                  >
                    {showA && showB && <span className="tl-show" style={{ left: x(showA) - x(s[0]), width: x(showB) - x(showA) + px }} />}
                  </Link>
                  {p.load_in_date && <span className="tl-mark" style={{ left: x(p.load_in_date) }} title={`Load-in ${shortDate(p.load_in_date)}`} />}
                  {p.strike_date && <span className="tl-mark" style={{ left: x(p.strike_date) + px }} title={`Strike ${shortDate(p.strike_date)}`} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p className="tl-legend muted small">
        <span className="tl-key bar" /> Production window <span className="tl-key show" /> Show days <span className="tl-key mark" /> Load-in / strike
      </p>
      {undated.length > 0 && (
        <p className="muted small">
          No dates yet: {undated.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ', '}
              <Link to={`/projects/${p.id}`}>{p.name}</Link>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

function MonthCalendar({ projects, tasks, people, everyone }: { projects: Project[]; tasks: Task[]; people: { id: string; full_name: string | null; email: string }[]; everyone: boolean }) {
  const today = todayISO();
  const [month, setMonth] = useState(firstOfMonth(today));
  const navigate = useNavigate();
  const first = new Date(month + 'T12:00:00Z');
  const lead = (first.getUTCDay() + 6) % 7; // weeks start Monday
  const gridStart = addDays(month, -lead);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weeks = cells[35].slice(0, 7) === month.slice(0, 7) ? 6 : 5;

  const byDay = useMemo(() => {
    const m: Record<string, { key: string; label: string; cls: string; to: string; title: string }[]> = {};
    const push = (d: string, e: (typeof m)[string][number]) => (m[d] ??= []).push(e);
    for (const p of projects) {
      if (p.show_start) {
        const endD = p.show_end && p.show_end >= p.show_start ? p.show_end : p.show_start;
        for (let d = p.show_start; d <= endD; d = addDays(d, 1)) {
          const weekStart = new Date(d + 'T12:00:00Z').getUTCDay() === 1;
          const labelled = d === p.show_start || weekStart;
          const last = d === endD || new Date(d + 'T12:00:00Z').getUTCDay() === 0;
          const multi = p.show_start !== endD;
          push(d, {
            key: 's' + p.id + d,
            label: p.name,
            cls: `ev show status-${p.status} ${multi ? (labelled ? 'first' : 'cont') : ''} ${multi && last ? 'end' : ''}`,
            to: `/projects/${p.id}`,
            title: `Show: ${p.name}`,
          });
        }
      }
      if (p.load_in_date) push(p.load_in_date, { key: 'l' + p.id, label: `Load-in · ${p.name}`, cls: 'ev milestone', to: `/projects/${p.id}`, title: `Load-in: ${p.name}` });
      if (p.strike_date) push(p.strike_date, { key: 'k' + p.id, label: `Strike · ${p.name}`, cls: 'ev milestone', to: `/projects/${p.id}`, title: `Strike: ${p.name}` });
    }
    for (const t of tasks) {
      if (!t.due_date) continue;
      const who = people.find((p) => p.id === t.assignee_id);
      push(t.due_date, {
        key: 't' + t.id,
        label: everyone && who ? `${t.title} · ${displayName(who).split(' ')[0]}` : t.title,
        cls: `ev task ${t.due_date < today ? 'late' : ''}`,
        to: `/projects/${t.project_id}?task=${t.id}`,
        title: `${t.title} (${t.projects?.name ?? ''})`,
      });
    }
    return m;
  }, [projects, tasks, people, everyone, today]);

  return (
    <div className="month card">
      <div className="month-bar">
        <h2>
          {MONTHS[Number(month.slice(5, 7)) - 1]} <span className="muted">{month.slice(0, 4)}</span>
        </h2>
        <div className="month-nav">
          <button className="button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">‹</button>
          <button className="button" onClick={() => setMonth(firstOfMonth(today))}>Today</button>
          <button className="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">›</button>
        </div>
      </div>
      <div className="month-grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="dow">{d}</div>
        ))}
        {cells.slice(0, weeks * 7).map((d) => {
          const evs = byDay[d] ?? [];
          return (
            <div key={d} className={`day ${d.slice(0, 7) !== month.slice(0, 7) ? 'other' : ''} ${d === today ? 'today' : ''}`}>
              <span className="day-n">{Number(d.slice(8))}</span>
              {evs.slice(0, 4).map((e) => (
                <button key={e.key} className={e.cls} title={e.title} onClick={() => navigate(e.to)}>
                  {e.label}
                </button>
              ))}
              {evs.length > 4 && <span className="more muted small">+{evs.length - 4} more</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FeedSheet({ onClose }: { onClose: () => void }) {
  const { me } = useSession();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    (async () => {
      const got = await supabase.from('calendar_feeds').select('token').eq('user_id', me.id).maybeSingle();
      if (got.data) return setToken(got.data.token);
      const made = await supabase.from('calendar_feeds').insert({ user_id: me.id }).select('token').single();
      if (made.data) setToken(made.data.token);
      else toast("Couldn't create your calendar link");
    })();
  }, [me]);

  async function reset() {
    if (!me) return;
    await supabase.from('calendar_feeds').delete().eq('user_id', me.id);
    const made = await supabase.from('calendar_feeds').insert({ user_id: me.id }).select('token').single();
    if (made.data) {
      setToken(made.data.token);
      toast('New link made. The old one stopped working.');
    }
  }

  const https = token ? `${window.location.origin}/cal/${token}.ics` : '';
  const webcal = https.replace(/^https?:/, 'webcal:');
  return (
    <Modal title="Add to my calendar" onClose={onClose}>
      <p className="muted">Your show dates, load-ins, strikes and the tasks assigned to you, in Google Calendar or Apple Calendar. It refreshes by itself; Google checks every few hours.</p>
      {token ? (
        <div className="feed-actions">
          <a className="button primary large" href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">
            Add to Google Calendar
          </a>
          <a className="button large" href={webcal}>
            Add to Apple Calendar
          </a>
          <button
            className="link-button"
            onClick={() => navigator.clipboard.writeText(https).then(() => toast('Link copied'))}
          >
            Copy link
          </button>
          <p className="muted small">This link is private to you. If it ever gets shared, <button className="link-button inline" onClick={reset}>make a new one</button>.</p>
        </div>
      ) : (
        <p className="muted">Making your link…</p>
      )}
    </Modal>
  );
}
