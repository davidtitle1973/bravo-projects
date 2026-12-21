import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Profile, Project, ProjectStatus, SavedView } from '../lib/types';
import { STATUS_LABEL, STATUS_ORDER } from '../lib/types';
import { dateRange, displayName, todayISO } from '../lib/format';
import { Avatar, Empty, Modal, toast } from '../components/ui';
import { Board } from '../components/Board';
import { nextLine } from '../lib/phases';
import { applyFilters, isDefault, WHEN_LABEL, type ProjectFilters } from '../lib/views';

export function Projects() {
  const { me, people, can } = useSession();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [params, setParams] = useSearchParams();
  const [creating, setCreatingState] = useState(params.get('new') === '1');
  const setCreating = (v: boolean) => {
    setCreatingState(v);
    if (!v && params.get('new')) setParams({}, { replace: true });
  };
  const [filters, setFilters] = useState<ProjectFilters>(() => {
    try {
      return JSON.parse(localStorage.getItem('projects-filters') ?? '{}');
    } catch {
      return {};
    }
  });
  const [views, setViews] = useState<SavedView[]>([]);
  const [activeView, setActiveView] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [moreFilters, setMoreFilters] = useState(false);
  const [counts, setCounts] = useState<Map<string, TaskCount>>(new Map());

  useEffect(() => {
    supabase
      .from('projects')
      .select('*, clients(id,name)')
      .order('show_start', { ascending: true, nullsFirst: false })
      .then(({ data }) => setProjects((data as Project[]) ?? []));
    supabase
      .from('saved_views')
      .select('*')
      .eq('page', 'projects')
      .order('sort_order')
      .order('created_at')
      .then(({ data }) => setViews((data as SavedView[]) ?? []));
    supabase
      .from('tasks')
      .select('project_id,status,due_date')
      .limit(20000)
      .then(({ data }) => {
        const today = todayISO();
        const m = new Map<string, TaskCount>();
        for (const t of (data as { project_id: string | null; status: string; due_date: string | null }[]) ?? []) {
          if (!t.project_id) continue;
          const c = m.get(t.project_id) ?? { done: 0, total: 0, late: 0 };
          c.total++;
          if (t.status === 'done') c.done++;
          else if (t.due_date && t.due_date < today) c.late++;
          m.set(t.project_id, c);
        }
        setCounts(m);
      });
  }, []);
  useEffect(() => localStorage.setItem('projects-filters', JSON.stringify(filters)), [filters]);

  const set = (patch: Partial<ProjectFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setActiveView(null);
  };
  const layout = filters.layout ?? 'list';
  const shown = useMemo(() => applyFilters(projects ?? [], filters, me?.id), [projects, filters, me]);
  const clients = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects ?? []) if (p.clients) m.set(p.clients.id, p.clients.name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [projects]);
  const producers = people.filter((p) => p.active && p.role !== 'freelancer');

  const grouped = useMemo(() => {
    const m = new Map<ProjectStatus, Project[]>();
    for (const s of STATUS_ORDER) m.set(s, []);
    for (const p of shown) m.get(p.status)?.push(p);
    return m;
  }, [shown]);
  const visible = STATUS_ORDER.filter((s) => filters.showDone || s !== 'complete');

  function canMove() {
    return !!me && me.role !== 'freelancer';
  }
  async function move(p: Project, status: ProjectStatus) {
    setProjects((ps) => ps?.map((x) => (x.id === p.id ? { ...x, status } : x)) ?? null);
    const { data, error } = await supabase.from('projects').update({ status }).eq('id', p.id).select('id');
    if (error || !data?.length) {
      setProjects((ps) => ps?.map((x) => (x.id === p.id ? { ...x, status: p.status } : x)) ?? null);
      return toast("You can't change that project's status");
    }
    toast(`${p.name} moved to ${STATUS_LABEL[status]}`, { label: 'Undo', run: () => move({ ...p, status }, p.status) });
  }

  function applyView(v: SavedView) {
    setFilters({ ...(v.config as ProjectFilters) });
    setActiveView(v.id);
  }
  async function saveView(name: string, shared: boolean) {
    const { data, error } = await supabase
      .from('saved_views')
      .insert({ page: 'projects', name, shared, config: filters, sort_order: views.length })
      .select('*')
      .single();
    if (error || !data) return toast("Couldn't save that view");
    setViews((vs) => [...vs, data as SavedView]);
    setActiveView((data as SavedView).id);
    setSaving(false);
  }
  async function deleteView(v: SavedView) {
    setViews((vs) => vs.filter((x) => x.id !== v.id));
    if (activeView === v.id) setActiveView(null);
    const { error } = await supabase.from('saved_views').delete().eq('id', v.id);
    if (error) return setViews((vs) => [...vs, v]);
    toast(`Removed "${v.name}"`, {
      label: 'Undo',
      run: async () => {
        const { id: _i, created_at: _c, ...rest } = v;
        const { data } = await supabase.from('saved_views').insert(rest).select('*').single();
        if (data) setViews((vs) => [...vs, data as SavedView]);
      },
    });
  }

  return (
    <div className={`page ${layout === 'board' ? 'wide' : ''}`}>
      <header className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="subtitle">Booked work only. Leads and pipeline stay in HubSpot.</p>
        </div>
        <div className="header-actions">
          <div className="segmented" role="tablist" aria-label="Layout">
            <button className={layout === 'list' ? 'on' : ''} onClick={() => setFilters((f) => ({ ...f, layout: 'list' }))}>
              List
            </button>
            <button className={layout === 'board' ? 'on' : ''} onClick={() => setFilters((f) => ({ ...f, layout: 'board' }))}>
              Board
            </button>
          </div>
          {can('createProject') && (
            <button className="button primary" onClick={() => setCreating(true)}>
              New project
            </button>
          )}
        </div>
      </header>

      <div className="views-row">
        <button className={`chip ${activeView === null && isDefault(filters) ? 'on' : ''}`} onClick={() => (setFilters((f) => ({ layout: f.layout })), setActiveView(null))}>
          All open
        </button>
        <button className={`chip ${activeView === null && filters.producer === 'me' && !filters.q && !filters.client && !filters.when ? 'on' : ''}`} onClick={() => (setFilters((f) => ({ layout: f.layout, producer: 'me' })), setActiveView(null))}>
          I'm producing
        </button>
        <button className={`chip ${activeView === null && filters.when === 'next30' && !filters.producer && !filters.q && !filters.client ? 'on' : ''}`} onClick={() => (setFilters((f) => ({ layout: f.layout, when: 'next30' })), setActiveView(null))}>
          Next 30 days
        </button>
        {views.map((v) => (
          <span key={v.id} className={`chip ${activeView === v.id ? 'on' : ''}`}>
            <button onClick={() => applyView(v)}>
              {v.name}
              {v.shared && <span className="chip-shared" title="Shared with the team"> · team</span>}
            </button>
            {v.user_id === me?.id && (
              <button className="chip-x" aria-label={`Remove ${v.name}`} onClick={() => deleteView(v)}>
                ×
              </button>
            )}
          </span>
        ))}
        {!isDefault(filters) && !activeView && (
          <button className="link-button" onClick={() => setSaving(true)}>
            Save view
          </button>
        )}
        <button className={`link-button views-more ${moreFilters ? 'on' : ''}`} onClick={() => setMoreFilters((v) => !v)} aria-expanded={moreFilters}>
          Filter
        </button>
      </div>

      {moreFilters || filters.q || filters.client || (filters.producer && filters.producer !== 'me') || (filters.when && filters.when !== 'next30') || filters.showDone ? (
      <div className="filters">
        <input className="filter-search" type="search" placeholder="Filter by name, client, venue" value={filters.q ?? ''} onChange={(e) => set({ q: e.target.value })} />
        <select className={`select ${filters.producer ? 'set' : ''}`} value={filters.producer ?? ''} onChange={(e) => set({ producer: e.target.value })}>
          <option value="">Any producer</option>
          <option value="me">Me</option>
          {producers.map((p) => (
            <option key={p.id} value={p.id}>
              {displayName(p)}
            </option>
          ))}
        </select>
        <select className={`select ${filters.client ? 'set' : ''}`} value={filters.client ?? ''} onChange={(e) => set({ client: e.target.value })}>
          <option value="">Any client</option>
          {clients.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select className={`select ${filters.when ? 'set' : ''}`} value={filters.when ?? ''} onChange={(e) => set({ when: e.target.value as ProjectFilters['when'] })}>
          {Object.entries(WHEN_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label className="toggle">
          <input type="checkbox" checked={!!filters.showDone} onChange={(e) => set({ showDone: e.target.checked })} />
          Show complete
        </label>
        {!isDefault(filters) && (
          <button className="link-button" onClick={() => (setFilters((f) => ({ layout: f.layout })), setActiveView(null))}>
            Clear
          </button>
        )}
      </div>
      ) : null}

      {projects !== null && projects.length === 0 && <Empty title="No projects yet">Projects appear here once work is booked.</Empty>}
      {projects !== null && projects.length > 0 && shown.length === 0 && <Empty title="Nothing matches">Try clearing a filter.</Empty>}

      {layout === 'board' && shown.length > 0 && (
        <Board<Project, ProjectStatus>
          columns={visible.map((s) => ({ key: s, label: STATUS_LABEL[s], className: `status-${s}` }))}
          items={shown}
          columnOf={(p) => p.status}
          canMove={canMove}
          onMove={move}
          renderCard={(p) => {
            const producer = people.find((x) => x.id === p.producer_id);
            return (
              <Link to={`/projects/${p.id}`} className="pcard" draggable={false}>
                <span className="pcard-name">{p.name}</span>
                {p.clients?.name && <span className="muted small">{p.clients.name}</span>}
                <span className="pcard-foot">
                  <span className="muted small">{dateRange(p.show_start, p.show_end) || 'No dates'}</span>
                  <Avatar person={producer} size={20} />
                </span>
              </Link>
            );
          }}
        />
      )}

      {layout === 'list' && shown.length > 0 && (
        <div className="plist">
          <div className="plist-head" aria-hidden>
            <span>Job</span>
            <span>Phase</span>
            <span>Next</span>
            <span>Tasks</span>
            <span />
          </div>
          {visible.map((status) => {
            const list = grouped.get(status) ?? [];
            if (list.length === 0) return null;
            return (
              <section key={status} className="plist-group">
                <h3 className="plist-title">
                  <span className={`dot status-${status}`} />
                  {STATUS_LABEL[status]} <span className="count">{list.length}</span>
                </h3>
                {list.map((p) => (
                  <ProjectRow key={p.id} p={p} producer={people.find((x) => x.id === p.producer_id)} count={counts.get(p.id)} />
                ))}
              </section>
            );
          })}
        </div>
      )}

      {creating && <NewProject onClose={() => setCreating(false)} />}
      {saving && <SaveView onSave={saveView} onClose={() => setSaving(false)} />}
    </div>
  );
}

type TaskCount = { done: number; total: number; late: number };

const TRACK: ProjectStatus[] = ['booked', 'in_production', 'install', 'live', 'wrap'];

function PhaseTrack({ status }: { status: ProjectStatus }) {
  const at = TRACK.indexOf(status);
  const done = status === 'complete';
  return (
    <span className="ptrack" title={STATUS_LABEL[status]}>
      {TRACK.map((k, i) => (
        <i key={k} className={done ? 'past' : i < at ? 'past' : i === at ? `now status-${k}` : ''} />
      ))}
      <span className="ptrack-label">{STATUS_LABEL[status]}</span>
    </span>
  );
}

function ProjectRow({ p, producer, count }: { p: Project; producer: Profile | undefined; count: TaskCount | undefined }) {
  const next = nextLine(p);
  const late = !!count?.late;
  const pct = count && count.total ? Math.round((count.done / count.total) * 100) : 0;
  return (
    <Link to={`/projects/${p.id}`} className="prow">
      <span className="prow-main">
        <span className="prow-name">{p.name}</span>
        <span className="prow-sub">{[p.clients?.name, p.agency_partner, p.venue || p.city].filter(Boolean).join(' · ') || ' '}</span>
      </span>
      <PhaseTrack status={p.status} />
      <span className={`prow-next ${next.soon ? 'soon' : ''}`}>
        {next.text}
        {p.show_start && <span className="prow-dates">{dateRange(p.show_start, p.show_end)}</span>}
      </span>
      <span className="prow-tasks">
        {count && count.total > 0 ? (
          <>
            <span>
              {count.done}/{count.total}
              {late && <span className="prow-late"> · {count.late} late</span>}
            </span>
            <span className="pbar">
              <span style={{ width: `${pct}%` }} />
            </span>
          </>
        ) : (
          <span className="muted">No tasks</span>
        )}
      </span>
      <span className="prow-lead" title={producer ? `Lead: ${displayName(producer)}` : 'No lead yet'}>
        <Avatar person={producer} size={24} />
      </span>
    </Link>
  );
}

function SaveView({ onSave, onClose }: { onSave: (name: string, shared: boolean) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  return (
    <Modal title="Save this view" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim(), shared);
        }}
      >
        <label>
          Name
          <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Simon's shows this quarter" />
        </label>
        <label className="toggle">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
          Share with the team
        </label>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

function NewProject({ onClose }: { onClose: () => void }) {
  const { me, people } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [showStart, setShowStart] = useState('');
  const [producer, setProducer] = useState(me?.id ?? '');
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [template, setTemplate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('templates').select('id,name').order('name').then(({ data }) => setTemplates(data ?? []));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    let clientId: string | null = null;
    if (client.trim()) {
      const { data: existing } = await supabase.from('clients').select('id').ilike('name', client.trim()).maybeSingle();
      clientId = existing?.id ?? null;
      if (!clientId) {
        const { data: made } = await supabase.from('clients').insert({ name: client.trim() }).select('id').single();
        clientId = made?.id ?? null;
      }
    }
    const { data, error } = await supabase
      .from('projects')
      .insert({ name: name.trim(), client_id: clientId, show_start: showStart || null, producer_id: producer || null })
      .select('id')
      .single();
    if (error || !data) {
      setSaving(false);
      toast("Couldn't create the project");
      return;
    }
    if (template) await supabase.rpc('apply_template', { p_project: data.id, p_template: template });
    navigate(`/projects/${data.id}`);
  }

  return (
    <Modal title="New project" onClose={onClose}>
      <form className="form" onSubmit={create}>
        <label>
          Project name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="VTEX at NRF 2027" />
        </label>
        <label>
          Client
          <input value={client} onChange={(e) => setClient(e.target.value)} placeholder="VTEX" />
        </label>
        <div className="form-row">
          <label>
            Show or live date
            <input type="date" value={showStart} onChange={(e) => setShowStart(e.target.value)} />
          </label>
          <label>
            Producer
            <select className="select" value={producer} onChange={(e) => setProducer(e.target.value)}>
              <option value="">None yet</option>
              {people
                .filter((p) => p.active && p.role !== 'freelancer')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {displayName(p)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label>
          Start from a template
          <select className="select" value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value="">Blank project</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {template && !showStart && <span className="hint">Add the show date so task due dates can be filled in.</span>}
        </label>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={saving || !name.trim()}>
            {saving ? 'Creating…' : 'Create project'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
