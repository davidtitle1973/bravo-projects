import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Project, ProjectStatus } from '../lib/types';
import { STATUS_LABEL, STATUS_ORDER } from '../lib/types';
import { dateRange, displayName } from '../lib/format';
import { Avatar, Empty, Modal, StatusPill, toast } from '../components/ui';

export function Projects() {
  const { people, can } = useSession();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    supabase
      .from('projects')
      .select('*, clients(id,name)')
      .order('show_start', { ascending: true, nullsFirst: false })
      .then(({ data }) => setProjects((data as Project[]) ?? []));
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<ProjectStatus, Project[]>();
    for (const s of STATUS_ORDER) m.set(s, []);
    for (const p of projects ?? []) m.get(p.status)?.push(p);
    return m;
  }, [projects]);

  const visible = STATUS_ORDER.filter((s) => showDone || s !== 'complete');

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="subtitle">Booked work only. Leads and pipeline stay in HubSpot.</p>
        </div>
        <div className="header-actions">
          <label className="toggle">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Show complete
          </label>
          {can('createProject') && (
            <button className="button primary" onClick={() => setCreating(true)}>
              New project
            </button>
          )}
        </div>
      </header>

      {projects !== null && projects.length === 0 && (
        <Empty title="No projects yet">Projects appear here once work is booked.</Empty>
      )}

      {visible.map((status) => {
        const list = grouped.get(status) ?? [];
        if (list.length === 0) return null;
        return (
          <section key={status} className="group">
            <h3>
              {STATUS_LABEL[status]} <span className="count">{list.length}</span>
            </h3>
            <div className="card list">
              {list.map((p) => {
                const producer = people.find((x) => x.id === p.producer_id);
                return (
                  <Link key={p.id} to={`/projects/${p.id}`} className="project-row">
                    <div className="project-main">
                      <span className="project-name">{p.name}</span>
                      <span className="muted">{[p.clients?.name, p.venue || p.city].filter(Boolean).join(' · ')}</span>
                    </div>
                    <span className="project-dates">{dateRange(p.show_start, p.show_end)}</span>
                    <StatusPill status={p.status} />
                    <span className="project-producer" title={producer ? `Producer: ${displayName(producer)}` : 'No producer'}>
                      <Avatar person={producer} size={24} />
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}

      {creating && <NewProject onClose={() => setCreating(false)} />}
    </div>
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
                .filter((p) => p.active && (p.role === 'producer' || p.role === 'admin'))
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
