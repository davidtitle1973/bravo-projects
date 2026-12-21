import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Activity, Project, ProjectStatus, Task, TaskStatus } from '../lib/types';
import { STATUS_LABEL, STATUS_ORDER } from '../lib/types';
import { addDays, displayName, relativeTime, shortDate, todayISO } from '../lib/format';
import { daysBetween, nextMilestone } from '../lib/phases';
import { TaskRow } from '../components/TaskRow';
import { Updates } from '../components/Updates';
import { TaskPanel } from '../components/TaskPanel';
import { Attachments } from '../components/Attachments';
import { Board } from '../components/Board';
import { ProjectOverview } from '../components/ProjectOverview';
import { TaskComposer, type NewTask } from '../components/TaskComposer';
import { Avatar, DateField, EditableText, Empty, PersonSelect, StatusPill, toast } from '../components/ui';

type Tab = 'tasks' | 'updates' | 'overview' | 'files' | 'team' | 'activity';

export function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const { me, people } = useSession();
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<{ user_id: string; title: string | null }[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [params, setParams] = useSearchParams();
  const openId = params.get('task');
  const openTask = useCallback(
    (tid: string | null) => {
      const next = new URLSearchParams(params);
      if (tid) next.set('task', tid);
      else next.delete('task');
      setParams(next, { replace: !tid });
    },
    [params, setParams],
  );
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'tasks');
  const [updateCount, setUpdateCount] = useState<number | null>(null);
  const [hideDone, setHideDone] = useState(true);
  const [taskLayout, setTaskLayout] = useState<'list' | 'board'>(() => (localStorage.getItem('task-layout') as 'list' | 'board') || 'list');

  useEffect(() => {
    if (!id) return;
    supabase.from('projects').select('*, clients(id,name)').eq('id', id).maybeSingle().then(({ data }) => setProject(data as Project | null));
    supabase.from('tasks').select('*').eq('project_id', id).order('sort_order').order('due_date', { nullsFirst: false }).then(({ data }) => setTasks((data as Task[]) ?? []));
    supabase.from('project_members').select('user_id,title').eq('project_id', id).then(({ data }) => setMembers(data ?? []));
    supabase.from('comments').select('id', { count: 'exact', head: true }).eq('project_id', id).then(({ count }) => setUpdateCount(count ?? 0));
  }, [id]);

  useEffect(() => {
    if (tab === 'activity' && id) {
      supabase.from('activity').select('*').eq('project_id', id).order('at', { ascending: false }).limit(100).then(({ data }) => setActivity((data as Activity[]) ?? []));
    }
  }, [tab, id]);

  const role = me?.role;
  const canEdit = !!role && role !== 'freelancer';
  const canAddTask = canEdit;

  const topLevel = useMemo(() => tasks.filter((t) => !t.parent_id), [tasks]);
  const visibleTasks = useMemo(() => (hideDone ? topLevel.filter((t) => t.status !== 'done') : topLevel), [topLevel, hideDone]);
  const doneCount = topLevel.filter((t) => t.status === 'done').length;
  const subs = useMemo(() => {
    const m: Record<string, Task[]> = {};
    for (const t of tasks) if (t.parent_id) (m[t.parent_id] ??= []).push(t);
    return m;
  }, [tasks]);
  const titles = useMemo(() => Object.fromEntries(tasks.map((t) => [t.id, t.title])), [tasks]);
  const current = openId ? tasks.find((t) => t.id === openId) : undefined;
  const team = useMemo(() => [project?.producer_id, ...members.map((m) => m.user_id)].filter(Boolean) as string[], [project?.producer_id, members]);

  const today = todayISO();
  const weekEnd = addDays(today, 6);
  const openTop = topLevel.filter((t) => t.status !== 'done');
  const lateCount = openTop.filter((t) => t.due_date && t.due_date < today).length;
  const thisWeekCount = openTop.filter((t) => t.due_date && t.due_date >= today && t.due_date <= weekEnd).length;
  const taskGroups = useMemo(() => groupTasks(visibleTasks, project ?? null, today), [visibleTasks, project, today]);

  if (project === undefined) return <div className="page" />;
  if (project === null) return <div className="page"><Empty title="Project not found">It may have been removed, or you may not have access.</Empty></div>;

  async function save(patch: Partial<Project>) {
    setProject((p) => (p ? { ...p, ...patch } : p));
    const { error } = await supabase.from('projects').update(patch).eq('id', project!.id);
    if (error) toast("Couldn't save that change");
  }
  async function updateTask(t: Task, patch: Partial<Task>) {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('tasks').update(patch).eq('id', t.id);
    if (error) toast("Couldn't save that change");
  }
  async function addTask(n: NewTask): Promise<boolean> {
    const sort = (tasks.at(-1)?.sort_order ?? 0) + 1;
    const { subtasks, ...fields } = n;
    const { data, error } = await supabase.from('tasks').insert({ project_id: project!.id, sort_order: sort, ...fields }).select('*').single();
    if (error || !data) {
      toast("Couldn't add the task");
      return false;
    }
    const added: Task[] = [data as Task];
    if (subtasks.length) {
      const { data: kids, error: e2 } = await supabase
        .from('tasks')
        .insert(subtasks.map((title, i) => ({ project_id: project!.id, parent_id: data.id, title, sort_order: i + 1, assignee_id: n.assignee_id })))
        .select('*');
      if (e2) toast("Added the task, but couldn't add its subtasks");
      else added.push(...((kids as Task[]) ?? []));
    }
    setTasks((ts) => [...ts, ...added]);
    if (n.status === 'done') setHideDone(false);
    toast(`Added "${n.title}"`, { label: 'Open', run: () => openTask(data.id) });
    return true;
  }
  async function addSubtask(parent: Task, title: string) {
    const kids = subs[parent.id] ?? [];
    const sort = (kids.at(-1)?.sort_order ?? 0) + 1;
    const mineOnly = !canAddTask; // the task's owner breaking down their own task
    const { data, error } = await supabase
      .from('tasks')
      .insert({ project_id: parent.project_id, parent_id: parent.id, title, sort_order: sort, assignee_id: mineOnly ? me?.id : null })
      .select('*')
      .single();
    if (error || !data) return toast("Couldn't add the subtask");
    setTasks((ts) => [...ts, data as Task]);
  }
  async function deleteTask(t: Task) {
    const removed = [t, ...(subs[t.id] ?? [])];
    openTask(null);
    setTasks((ts) => ts.filter((x) => !removed.some((r) => r.id === x.id)));
    const { error } = await supabase.from('tasks').delete().eq('id', t.id);
    if (error) {
      setTasks((ts) => [...ts, ...removed]);
      return toast("Couldn't delete that task");
    }
    toast(`Deleted "${t.title}"`, {
      label: 'Undo',
      run: async () => {
        const rows = removed.map(({ projects: _p, ...r }) => r);
        const { error: e2 } = await supabase.from('tasks').insert(rows);
        if (e2) return toast("Couldn't bring it back");
        setTasks((ts) => [...ts, ...removed].sort((a, b) => a.sort_order - b.sort_order));
      },
    });
  }
  async function addMember(userId: string | null) {
    if (!userId || members.some((m) => m.user_id === userId)) return;
    const { error } = await supabase.from('project_members').insert({ project_id: project!.id, user_id: userId });
    if (error) return toast("Couldn't add that person");
    setMembers((ms) => [...ms, { user_id: userId, title: null }]);
  }
  async function removeMember(userId: string) {
    await supabase.from('project_members').delete().eq('project_id', project!.id).eq('user_id', userId);
    setMembers((ms) => ms.filter((m) => m.user_id !== userId));
  }

  const producer = people.find((p) => p.id === project.producer_id);

  return (
    <div className="page project wide">
      <nav className="crumbs">
        <Link to="/projects">Projects</Link>
      </nav>
      <div className="pj-layout">
      <div className="pj-main">
      <header className="project-header">
        <div className="project-title">
          <EditableText className="h1" value={project.name} onSave={(v) => v && save({ name: v })} disabled={!canEdit} />
          <div className="project-sub">
            {project.clients?.name && <span>{project.clients.name}</span>}
            {project.agency_partner && <span>via {project.agency_partner}</span>}
            {canEdit ? (
              <select className={`select pill-select pill-${project.status}`} value={project.status} onChange={(e) => save({ status: e.target.value as ProjectStatus })} aria-label="Status">
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            ) : (
              <StatusPill status={project.status} />
            )}
          </div>
        </div>
        <Countdown project={project} />
      </header>

      <div className="summary">
        <EditableText value={project.summary} onSave={(v) => save({ summary: v || null })} disabled={!canEdit} placeholder="Add a one-line description of the job" multiline />
      </div>

      <MilestoneTrack project={project} />

      <div className="pj-stats">
        <div><strong>{lateCount}</strong><span className={lateCount ? 'late' : ''}>overdue</span></div>
        <div><strong>{thisWeekCount}</strong><span>due this week</span></div>
        <div><strong>{doneCount}/{topLevel.length}</strong><span>tasks done</span></div>
      </div>

      <div className="tabs" role="tablist">
        {(['tasks', 'updates', 'overview', 'files', 'team', 'activity'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'tasks' ? `Tasks ${tasks.length - doneCount ? tasks.length - doneCount : ''}` : t === 'updates' ? `Updates ${updateCount ? updateCount : ''}` : t === 'overview' ? 'Overview' : t === 'files' ? 'Files' : t === 'team' ? 'Team' : 'Activity'}
          </button>
        ))}
      </div>

      {tab === 'tasks' && (
        <div className="tasks-bar">
          <div className="segmented small" role="tablist" aria-label="Task layout">
            {(['list', 'board'] as const).map((l) => (
              <button key={l} className={taskLayout === l ? 'on' : ''} onClick={() => (setTaskLayout(l), localStorage.setItem('task-layout', l))}>
                {l === 'list' ? 'List' : 'Board'}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'tasks' && taskLayout === 'board' && canAddTask && (
        <div className="card composer-card">
          <TaskComposer project={project} people={people} team={team} onAdd={addTask} />
        </div>
      )}

      {tab === 'tasks' && taskLayout === 'board' && (
        <Board<Task, TaskStatus>
          columns={[
            { key: 'todo', label: 'To do' },
            { key: 'doing', label: 'Doing', className: 'status-in_production' },
            { key: 'blocked', label: 'Blocked', className: 'col-blocked' },
            { key: 'done', label: 'Done', className: 'status-live' },
          ]}
          items={topLevel}
          columnOf={(t) => t.status}
          canMove={(t) => canEdit || t.assignee_id === me?.id}
          onMove={(t, status) => updateTask(t, { status })}
          renderCard={(t) => {
            const who = people.find((p) => p.id === t.assignee_id);
            const kids = subs[t.id];
            return (
              <button className="pcard as-button" onClick={() => openTask(t.id)}>
                <span className="pcard-name">{t.title}</span>
                <span className="pcard-foot">
                  <span className={`muted small ${t.status !== 'done' && t.due_date && t.due_date < new Date().toISOString().slice(0, 10) ? 'late' : ''}`}>
                    {shortDate(t.due_date)}
                    {kids ? ` · ${kids.filter((k) => k.status === 'done').length}/${kids.length}` : ''}
                  </span>
                  {who && <Avatar person={who} size={20} />}
                </span>
              </button>
            );
          }}
        />
      )}

      {tab === 'tasks' && taskLayout === 'list' && (
        <section>
          {taskGroups.map((g) => (
            <div key={g.key} className={`tgroup ${g.key === 'late' ? 'tgroup-late' : ''}`}>
              <h3 className="tgroup-title">
                {g.label} <span className="count">{g.tasks.length}</span>
              </h3>
              <div className="card list">
                {g.tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    people={people}
                    canEdit={canEdit}
                    onChange={(p) => updateTask(t, p)}
                    onOpen={() => openTask(t.id)}
                    subCount={subs[t.id] ? { done: subs[t.id].filter((x) => x.status === 'done').length, total: subs[t.id].length } : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="card list tgroup-add">
            {canAddTask && (
              <TaskComposer project={project} people={people} team={team} onAdd={addTask} />
            )}
            {!canAddTask && visibleTasks.length === 0 && <div className="task muted">No open tasks.</div>}
          </div>
          {doneCount > 0 && (
            <button className="link-button" onClick={() => setHideDone((h) => !h)}>
              {hideDone ? `Show ${doneCount} completed` : 'Hide completed'}
            </button>
          )}
        </section>
      )}

      {tab === 'updates' && (
        <Updates projectId={project.id} taskTitles={titles} onCount={setUpdateCount} />
      )}

      {tab === 'overview' && (
        <ProjectOverview full value={project.overview} onSave={(v) => save({ overview: v || null })} disabled={!canEdit} />
      )}
      {tab === 'overview' && !project.overview && !canEdit && <Empty title="No overview yet">The producer hasn't written one.</Empty>}

      {tab === 'files' && (
        <section className="card">
          <Attachments projectId={project.id} showTask taskTitles={titles} />
        </section>
      )}

      {current && (
        <TaskPanel
          task={current}
          subtasks={subs[current.id] ?? []}
          people={people}
          canEdit={canEdit}
          canAdd={canAddTask}
          onChange={updateTask}
          onAddSubtask={(title) => addSubtask(current, title)}
          onDelete={deleteTask}
          onOpen={openTask}
          onClose={() => openTask(null)}
        />
      )}

      {tab === 'team' && (
        <section className="card list">
          {producer && (
            <div className="person-row">
              <Avatar person={producer} size={28} />
              <span>{displayName(producer)}</span>
              <span className="muted">Producer</span>
            </div>
          )}
          {members.map((m) => {
            const p = people.find((x) => x.id === m.user_id);
            return (
              <div key={m.user_id} className="person-row">
                <Avatar person={p} size={28} />
                <span>{displayName(p)}</span>
                <span className="muted">{m.title ?? ''}</span>
                {canEdit && (
                  <button className="link-button" onClick={() => removeMember(m.user_id)}>
                    Remove
                  </button>
                )}
              </div>
            );
          })}
          {canEdit && (
            <div className="person-row">
              <PersonSelect people={people.filter((p) => p.id !== project.producer_id && !members.some((m) => m.user_id === p.id))} value={null} onChange={addMember} placeholder="Add someone to the team" />
            </div>
          )}
        </section>
      )}

      {tab === 'activity' && (
        <section className="card list">
          {activity.length === 0 && <div className="task muted">No changes yet.</div>}
          {activity.map((a) => {
            const who = people.find((p) => p.id === a.actor_id);
            return (
              <div key={a.id} className="activity-row">
                <Avatar person={who} size={22} />
                <span>
                  <strong>{who ? displayName(who) : 'System'}</strong> {describe(a, people)}
                </span>
                <span className="muted small">{relativeTime(a.at)}</span>
              </div>
            );
          })}
        </section>
      )}
      </div>

      <aside className="pj-aside">
        <section className="inspector">
          <h2>Details</h2>
          <Fact label="Lead producer">
            {canEdit ? (
              <PersonSelect people={people.filter((p) => p.role !== 'freelancer')} value={project.producer_id} onChange={(v) => save({ producer_id: v })} placeholder="None yet" />
            ) : (
              <span className="inline-person"><Avatar person={producer} size={20} /> {producer ? displayName(producer) : 'None yet'}</span>
            )}
          </Fact>
          <Fact label="Agency partner"><EditableText value={project.agency_partner} onSave={(v) => save({ agency_partner: v || null })} disabled={!canEdit} placeholder="None" /></Fact>
          <Fact label="Venue"><EditableText value={project.venue} onSave={(v) => save({ venue: v || null })} disabled={!canEdit} placeholder="Add venue" /></Fact>
          <Fact label="City"><EditableText value={project.city} onSave={(v) => save({ city: v || null })} disabled={!canEdit} placeholder="Add city" /></Fact>
        </section>
        <section className="inspector">
          <h2>Dates</h2>
          <Fact label="Load-in"><DateField value={project.load_in_date} onSave={(v) => save({ load_in_date: v })} disabled={!canEdit} /></Fact>
          <Fact label="Show starts"><DateField value={project.show_start} onSave={(v) => save({ show_start: v })} disabled={!canEdit} /></Fact>
          <Fact label="Show ends"><DateField value={project.show_end} onSave={(v) => save({ show_end: v })} disabled={!canEdit} /></Fact>
          <Fact label="Strike"><DateField value={project.strike_date} onSave={(v) => save({ strike_date: v })} disabled={!canEdit} /></Fact>
        </section>
        <section className="inspector">
          <h2>Links</h2>
          <Fact label="Drive folder">
            {canEdit ? (
              <span className="fact-link">
                <EditableText value={project.drive_folder_url} onSave={(v) => save({ drive_folder_url: v || null })} placeholder="Paste link" />
                {project.drive_folder_url && <a href={project.drive_folder_url} target="_blank" rel="noreferrer" aria-label="Open Drive folder">Open</a>}
              </span>
            ) : project.drive_folder_url ? (
              <a href={project.drive_folder_url} target="_blank" rel="noreferrer">Open folder</a>
            ) : (
              <span className="muted">None</span>
            )}
          </Fact>
          <Fact label="HubSpot deal"><EditableText value={project.hubspot_deal_id} onSave={(v) => save({ hubspot_deal_id: v || null })} disabled={!canEdit} placeholder="Deal ID" /></Fact>
        </section>
      </aside>
      </div>
    </div>
  );
}

type TaskGroup = { key: string; label: string; tasks: Task[] };

/** Sorts open tasks by when they're due: overdue, this week, before load-in, later, no date; then done. */
function groupTasks(list: Task[], p: Project | null, today: string): TaskGroup[] {
  const weekEnd = addDays(today, 6);
  const anchor = p?.load_in_date ?? p?.show_start ?? null;
  const anchorLabel = p?.load_in_date ? 'load-in' : 'the show';
  const g: Record<string, TaskGroup> = {
    late: { key: 'late', label: 'Overdue', tasks: [] },
    week: { key: 'week', label: 'This week', tasks: [] },
    before: { key: 'before', label: anchor ? `Before ${anchorLabel}, ${shortDate(anchor)}` : 'Later', tasks: [] },
    later: { key: 'later', label: 'Later', tasks: [] },
    none: { key: 'none', label: 'No due date', tasks: [] },
    done: { key: 'done', label: 'Done', tasks: [] },
  };
  for (const t of list) {
    if (t.status === 'done') g.done.tasks.push(t);
    else if (!t.due_date) g.none.tasks.push(t);
    else if (t.due_date < today) g.late.tasks.push(t);
    else if (t.due_date <= weekEnd) g.week.tasks.push(t);
    else if (!anchor || t.due_date <= anchor) g.before.tasks.push(t);
    else g.later.tasks.push(t);
  }
  const byDue = (a: Task, b: Task) => (a.due_date ?? '').localeCompare(b.due_date ?? '');
  for (const k of ['late', 'week', 'before', 'later']) g[k].tasks.sort(byDue);
  return Object.values(g).filter((x) => x.tasks.length > 0);
}

/** The big number in the header: days until the next milestone, or where the job stands. */
function Countdown({ project }: { project: Project }) {
  const today = todayISO();
  const live = project.show_start && project.show_start <= today && (project.show_end ?? project.show_start) >= today;
  if (live) {
    return (
      <div className="countdown is-live">
        <strong>Live</strong>
        <span>through {shortDate(project.show_end ?? project.show_start)}</span>
      </div>
    );
  }
  const m = nextMilestone(project, today);
  if (!m) return null;
  const d = daysBetween(today, m.date);
  return (
    <div className={`countdown ${d <= 7 ? 'soon' : ''}`}>
      <strong>{d === 0 ? 'Today' : d}</strong>
      <span>{d === 0 ? m.label.toLowerCase() : `${d === 1 ? 'day' : 'days'} to ${m.label.toLowerCase()}`}</span>
    </div>
  );
}

/** A line from start to strike with today marked, so the job's place in time reads at a glance. */
function MilestoneTrack({ project: p }: { project: Project }) {
  const today = todayISO();
  const points = [
    { label: 'Start', date: p.start_date },
    { label: 'Load-in', date: p.load_in_date },
    { label: 'Show', date: p.show_start },
    { label: 'Strike', date: p.strike_date ?? p.show_end },
  ].filter((x): x is { label: string; date: string } => !!x.date);
  if (points.length < 2) return null;
  const first = points[0].date < today ? points[0].date : today;
  const lastPoint = points[points.length - 1].date;
  const last = lastPoint > today ? lastPoint : today;
  const span = Math.max(1, daysBetween(first, last));
  const at = (d: string) => `${(daysBetween(first, d) / span) * 100}%`;
  // Labels of points that sit close together alternate above and below the line.
  const up: boolean[] = [];
  points.forEach((x, i) => {
    const close = i > 0 && daysBetween(points[i - 1].date, x.date) / span < 0.14;
    up.push(close && !up[i - 1]);
  });
  return (
    <div className="mtrack" aria-label={`Timeline: ${points.map((x) => `${x.label} ${shortDate(x.date)}`).join(', ')}`}>
      <div className="mtrack-line">
        <span className="mtrack-fill" style={{ width: at(today) }} />
        {points.map((x, i) => (
          <span
            key={x.label}
            className={`mtrack-point ${x.date < today ? 'past' : ''} ${up[i] ? 'up' : ''}`}
            style={{ left: at(x.date) }}
          >
            <i />
            <b>{x.label}</b>
            <em>{shortDate(x.date)}</em>
          </span>
        ))}
        <span className="mtrack-today" style={{ left: at(today) }} title="Today" />
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className="fact-value">{children}</span>
    </div>
  );
}

const FIELD_LABEL: Record<string, string> = {
  name: 'name', status: 'status', producer_id: 'producer', venue: 'venue', city: 'city', load_in_date: 'load-in',
  show_start: 'show start', show_end: 'show end', strike_date: 'strike', drive_folder_url: 'Drive folder',
  hubspot_deal_id: 'HubSpot deal', summary: 'summary', overview: 'overview', agency_partner: 'agency partner', title: 'title',
  assignee_id: 'assignee', due_date: 'due date', priority: 'priority', notes: 'notes',
};

function describe(a: Activity, people: { id: string; full_name: string | null; email: string }[]): string {
  const ch = (a.changes ?? {}) as Record<string, { from: unknown; to: unknown } | unknown>;
  if (a.table_name === 'tasks') {
    const title = (ch as { title?: unknown }).title;
    if (a.action === 'insert') return `added task "${String(title ?? '')}"`;
    if (a.action === 'delete') return `deleted task "${String(title ?? '')}"`;
    const status = (ch as { status?: { to: unknown } }).status;
    if (status && status.to === 'done') return 'completed a task';
  }
  if (a.action === 'insert') return a.table_name === 'projects' ? 'created the project' : 'added something';
  const parts = Object.entries(ch)
    .filter(([k]) => FIELD_LABEL[k])
    .map(([k, v]) => {
      const to = (v as { to: unknown }).to;
      let shown = to === null || to === '' ? 'empty' : String(to);
      if (k.endsWith('_id') && typeof to === 'string') {
        const p = people.find((x) => x.id === to);
        if (p) shown = displayName(p as never);
      }
      if (k.endsWith('date') || k.startsWith('show_')) shown = shortDate(String(to ?? '')) || 'empty';
      if (k === 'status' && typeof to === 'string') shown = STATUS_LABEL[to as ProjectStatus] ?? to;
      return `${FIELD_LABEL[k]} to ${shown}`;
    });
  return parts.length ? `changed ${parts.join(', ')}` : 'made a change';
}
