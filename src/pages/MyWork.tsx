import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Task } from '../lib/types';
import { addDays, todayISO } from '../lib/format';
import { TaskRow } from '../components/TaskRow';
import { Empty, toast } from '../components/ui';

export function MyWork() {
  const { me, people } = useSession();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!me) return;
    supabase
      .from('tasks')
      .select('*, projects(name)')
      .eq('assignee_id', me.id)
      .or(`status.neq.done,completed_at.gte.${new Date(Date.now() - 86400000).toISOString()}`)
      .order('due_date', { ascending: true, nullsFirst: false })
      .then(({ data }) => setTasks((data as Task[]) ?? []));
  }, [me]);

  const groups = useMemo(() => {
    const t = todayISO();
    const week = addDays(t, 7);
    const g = { Overdue: [] as Task[], Today: [] as Task[], 'Next 7 days': [] as Task[], Later: [] as Task[], 'No date': [] as Task[], 'Done today': [] as Task[] };
    for (const task of tasks ?? []) {
      if (task.status === 'done') g['Done today'].push(task);
      else if (!task.due_date) g['No date'].push(task);
      else if (task.due_date < t) g.Overdue.push(task);
      else if (task.due_date === t) g.Today.push(task);
      else if (task.due_date <= week) g['Next 7 days'].push(task);
      else g.Later.push(task);
    }
    return g;
  }, [tasks]);

  async function update(task: Task, patch: Partial<Task>) {
    setTasks((ts) => ts?.map((x) => (x.id === task.id ? { ...x, ...patch } : x)) ?? null);
    const { error } = await supabase.from('tasks').update(patch).eq('id', task.id);
    if (error) toast("Couldn't save that change");
  }

  const open = (tasks ?? []).filter((t) => t.status !== 'done').length;
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>My tasks</h1>
          <p className="subtitle">
            {hello}
            {me?.full_name ? `, ${me.full_name.split(' ')[0]}` : ''}.{' '}
            {tasks === null ? '' : open === 0 ? 'Nothing open.' : `${open} open ${open === 1 ? 'task' : 'tasks'}${groups.Overdue.length ? `, ${groups.Overdue.length} overdue` : ''}.`}
          </p>
        </div>
      </header>
      {tasks !== null && tasks.length === 0 && <Empty title="You're all clear">Tasks assigned to you on any project show up here.</Empty>}
      {Object.entries(groups).map(([label, list]) =>
        list.length === 0 ? null : (
          <section key={label} className={`group ${label === 'Overdue' ? 'group-late' : ''}`}>
            <h3>
              {label} <span className="count">{list.length}</span>
            </h3>
            <div className="card list">
              {list.map((t) => (
                <TaskRow key={t.id} task={t} people={people} canEdit={false} showProject onChange={(p) => update(t, p)} onOpen={() => navigate(`/projects/${t.project_id}?task=${t.id}`)} />
              ))}
            </div>
          </section>
        ),
      )}
    </div>
  );
}
