import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Activity, Project, ProjectStatus, Task } from '../lib/types';
import { STATUS_LABEL, STATUS_ORDER } from '../lib/types';
import { displayName, relativeTime, shortDate } from '../lib/format';
import { TaskRow } from '../components/TaskRow';
import { Updates } from '../components/Updates';
import { Avatar, DateField, EditableText, Empty, PersonSelect, StatusPill, toast } from '../components/ui';

type Tab = 'tasks' | 'updates' | 'team' | 'activity';

export function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const { me, people } = useSession();
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<{ user_id: string; title: string | null }[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'tasks');
  const [updateCount, setUpdateCount] = useState<number | null>(null);
  const [newTask, setNewTask] = useState('');
  const [hideDone, setHideDone] = useState(true);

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
  const isOn = !!me && (project?.producer_id === me.id || members.some((m) => m.user_id === me.id));
  const canEdit = role === 'admin' || (role === 'producer' && isOn);
  const canAddTask = canEdit || (role === 'member' && isOn);

  const visibleTasks = useMemo(() => (hideDone ? tasks.filter((t) => t.status !== 'done') : tasks), [tasks, hideDone]);
  const doneCount = tasks.filter((t) => t.status === 'done').length;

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
  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    const sort = (tasks.at(-1)?.sort_order ?? 0) + 1;
    const { data, error } = await supabase.from('tasks').insert({ project_id: project!.id, title: newTask.trim(), sort_order: sort }).select('*').single();
    if (error || !data) return toast("Couldn't add the task");
    setTasks((ts) => [...ts, data as Task]);
    setNewTask('');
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
    <div className="page project">
      <nav className="crumbs">
        <Link to="/projects">Projects</Link>
      </nav>
      <header className="project-header">
        <div className="project-title">
          <EditableText className="h1" value={project.name} onSave={(v) => v && save({ name: v })} disabled={!canEdit} />
          <div className="project-sub">
            {project.clients?.name && <span>{project.clients.name}</span>}
            {project.agency_partner && <span>via {project.agency_partner}</span>}
          </div>
        </div>
        {canEdit ? (
          <select className={`select pill-select pill-${project.status}`} value={project.status} onChange={(e) => save({ status: e.target.value as ProjectStatus })}>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        ) : (
          <StatusPill status={project.status} />
        )}
      </header>

      <div className="facts card">
        <Fact label="Producer">
          {canEdit ? (
            <PersonSelect people={people.filter((p) => p.role === 'producer' || p.role === 'admin')} value={project.producer_id} onChange={(v) => save({ producer_id: v })} placeholder="None yet" />
          ) : (
            <span className="inline-person"><Avatar person={producer} size={20} /> {producer ? displayName(producer) : 'None yet'}</span>
          )}
        </Fact>
        <Fact label="Agency partner"><EditableText value={project.agency_partner} onSave={(v) => save({ agency_partner: v || null })} disabled={!canEdit} /></Fact>
        <Fact label="Venue"><EditableText value={project.venue} onSave={(v) => save({ venue: v || null })} disabled={!canEdit} /></Fact>
        <Fact label="City"><EditableText value={project.city} onSave={(v) => save({ city: v || null })} disabled={!canEdit} /></Fact>
        <Fact label="Load-in"><DateField value={project.load_in_date} onSave={(v) => save({ load_in_date: v })} disabled={!canEdit} /></Fact>
        <Fact label="Show starts"><DateField value={project.show_start} onSave={(v) => save({ show_start: v })} disabled={!canEdit} /></Fact>
        <Fact label="Show ends"><DateField value={project.show_end} onSave={(v) => save({ show_end: v })} disabled={!canEdit} /></Fact>
        <Fact label="Strike"><DateField value={project.strike_date} onSave={(v) => save({ strike_date: v })} disabled={!canEdit} /></Fact>
        <Fact label="Drive folder">
          {canEdit ? (
            <EditableText value={project.drive_folder_url} onSave={(v) => save({ drive_folder_url: v || null })} placeholder="Paste link" />
          ) : project.drive_folder_url ? (
            <a href={project.drive_folder_url} target="_blank" rel="noreferrer">Open folder</a>
          ) : (
            <span className="muted">None</span>
          )}
        </Fact>
        <Fact label="HubSpot deal"><EditableText value={project.hubspot_deal_id} onSave={(v) => save({ hubspot_deal_id: v || null })} disabled={!canEdit} placeholder="Deal ID" /></Fact>
      </div>

      <div className="summary">
        <EditableText value={project.summary} onSave={(v) => save({ summary: v || null })} disabled={!canEdit} placeholder="Add a short summary of the job" multiline />
      </div>

      <div className="tabs" role="tablist">
        {(['tasks', 'updates', 'team', 'activity'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'tasks' ? `Tasks ${tasks.length - doneCount ? tasks.length - doneCount : ''}` : t === 'updates' ? `Updates ${updateCount ? updateCount : ''}` : t === 'team' ? 'Team' : 'Activity'}
          </button>
        ))}
      </div>

      {tab === 'tasks' && (
        <section>
          <div className="card list">
            {visibleTasks.map((t) => (
              <TaskRow key={t.id} task={t} people={people} canEdit={canEdit} onChange={(p) => updateTask(t, p)} />
            ))}
            {canAddTask && (
              <form className="task add-task" onSubmit={addTask}>
                <span className="check ghost">+</span>
                <input value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder="Add a task" />
              </form>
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
        <Updates projectId={project.id} taskTitles={Object.fromEntries(tasks.map((t) => [t.id, t.title]))} onCount={setUpdateCount} />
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
  hubspot_deal_id: 'HubSpot deal', summary: 'summary', agency_partner: 'agency partner', title: 'title',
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
