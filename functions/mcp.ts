// Bravo Projects connector for Claude (Model Context Protocol, Streamable HTTP, stateless JSON).
// Each request carries the person's own Supabase access token (issued by Supabase Auth's OAuth
// server after they approve on /oauth/consent). We query Supabase AS THAT PERSON, so the same
// row-level security as the app applies: team members never see money, freelancers only see
// their own work. No service key exists here.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './_lib/config';

type Ctx = { request: Request };
type Json = Record<string, unknown>;
type Tool = {
  name: string;
  description: string;
  inputSchema: Json;
  annotations?: Json;
  run: (db: SupabaseClient, args: Json, me: Me) => Promise<unknown>;
};
type Me = { id: string; email: string; full_name: string | null; role: string };

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PROJECT_STATUS = ['booked', 'in_production', 'install', 'live', 'wrap', 'complete', 'on_hold'];
const TASK_STATUS = ['todo', 'doing', 'blocked', 'done'];
const PROJECT_FIELDS = ['name', 'status', 'venue', 'city', 'agency_partner', 'start_date', 'load_in_date', 'show_start', 'show_end', 'strike_date', 'summary', 'drive_folder_url'];
const PROJECT_LIST = 'id,name,status,start_date,load_in_date,show_start,show_end,strike_date,venue,city,producer:profiles!projects_producer_id_fkey(full_name,email),client:clients(name)';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version', 'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id' };

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors, ...extra } });
}

function unauthorized(origin: string) {
  return json({ error: 'unauthorized', error_description: 'Sign in to Bravo Projects to use this connector.' }, 401, {
    'WWW-Authenticate': `Bearer realm="Bravo Projects", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
  });
}

function must<T>(res: { data: T | null; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message);
  if (res.data === null) throw new Error('Not found, or not visible to your role.');
  return res.data as NonNullable<T>;
}

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

async function findProject(db: SupabaseClient, ref: unknown): Promise<{ id: string; name: string }> {
  if (!ref || typeof ref !== 'string') throw new Error('Give a project id or part of its name.');
  if (isUuid(ref)) return must(await db.from('projects').select('id,name').eq('id', ref).maybeSingle());
  const rows = must(await db.from('projects').select('id,name').ilike('name', `%${ref}%`).limit(5));
  if (!rows.length) throw new Error(`No project matching "${ref}" that you can see.`);
  if (rows.length > 1) {
    const exact = rows.find((r) => r.name.toLowerCase() === ref.toLowerCase());
    if (exact) return exact;
    throw new Error(`"${ref}" matches several projects: ${rows.map((r) => r.name).join('; ')}. Be more specific or use the id.`);
  }
  return rows[0];
}

async function personId(db: SupabaseClient, who: unknown, me: Me): Promise<string | null | undefined> {
  if (who === undefined) return undefined;
  if (who === null || who === '') return null;
  if (who === 'me') return me.id;
  const s = String(who);
  const q = db.from('profiles').select('id,full_name,email').limit(3);
  const rows = must(await (s.includes('@') ? q.ilike('email', s) : q.ilike('full_name', `%${s}%`)));
  if (rows.length !== 1) throw new Error(rows.length ? `"${s}" matches several people: ${rows.map((r) => r.full_name).join(', ')}.` : `No one called "${s}" has signed in to Bravo Projects yet.`);
  return rows[0].id;
}

const date = { type: 'string', description: 'YYYY-MM-DD' };

const TOOLS: Tool[] = [
  {
    name: 'whoami',
    description: 'Who you are signed in as in Bravo Projects, and your role (admin, finance, producer, member, freelancer).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: async (_db, _a, me) => me,
  },
  {
    name: 'list_projects',
    description: 'List booked projects (Bravo client jobs). Filter by status or a name search. Leads and pipeline are not here; they live in HubSpot.',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: PROJECT_STATUS }, search: { type: 'string' }, include_complete: { type: 'boolean', description: 'Include complete jobs (default false)' } } },
    annotations: { readOnlyHint: true },
    run: async (db, a) => {
      let q = db.from('projects').select(PROJECT_LIST).order('show_start', { ascending: true, nullsFirst: false }).limit(200);
      if (a.status) q = q.eq('status', a.status as string);
      else if (!a.include_complete) q = q.neq('status', 'complete');
      if (a.search) q = q.ilike('name', `%${a.search}%`);
      return must(await q);
    },
  },
  {
    name: 'get_project',
    description: 'Full detail on one project: dates, venue, team, money (only if your role can see it), open tasks and the latest updates.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'Project id or part of its name' } }, required: ['project'] },
    annotations: { readOnlyHint: true },
    run: async (db, a) => {
      const p = await findProject(db, a.project);
      const [project, money, team, tasks, comments] = await Promise.all([
        db.from('projects').select('*, producer:profiles!projects_producer_id_fkey(full_name,email), client:clients(name)').eq('id', p.id).single(),
        db.from('project_financials').select('contract_value,budget_cost,actual_cost,invoiced,paid,deposit_due,notes').eq('project_id', p.id).maybeSingle(),
        db.from('project_members').select('title, person:profiles(full_name,email,role)').eq('project_id', p.id),
        db.from('tasks').select('id,title,status,due_date,parent_id,assignee:profiles!tasks_assignee_id_fkey(full_name)').eq('project_id', p.id).neq('status', 'done').order('due_date', { nullsFirst: false }).limit(150),
        db.from('comments').select('body,created_at,task_id,author:profiles(full_name)').eq('project_id', p.id).order('created_at', { ascending: false }).limit(15),
      ]);
      return {
        project: must(project),
        money: money.data ?? 'Not visible to your role',
        team: must(team),
        open_tasks: must(tasks),
        latest_updates: must(comments),
        link: `https://projects.bravomedia.com/projects/${p.id}`,
      };
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks. Defaults to your own open tasks. Filter by project, assignee, status or due date.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project id or part of its name' },
        assignee: { type: 'string', description: '"me" (default when no project is given), a name or an email' },
        status: { type: 'string', enum: TASK_STATUS },
        include_done: { type: 'boolean' },
        due_before: date,
      },
    },
    annotations: { readOnlyHint: true },
    run: async (db, a, me) => {
      let q = db.from('tasks').select('id,title,status,due_date,notes,project:projects(id,name),assignee:profiles!tasks_assignee_id_fkey(full_name)').order('due_date', { nullsFirst: false }).limit(300);
      if (a.project) q = q.eq('project_id', (await findProject(db, a.project)).id);
      const who = a.assignee ?? (a.project ? undefined : 'me');
      const pid = await personId(db, who, me);
      if (pid) q = q.eq('assignee_id', pid);
      if (a.status) q = q.eq('status', a.status as string);
      else if (!a.include_done) q = q.neq('status', 'done');
      if (a.due_before) q = q.lte('due_date', a.due_before as string);
      return must(await q);
    },
  },
  {
    name: 'search',
    description: 'Search project names, task titles and task notes.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    annotations: { readOnlyHint: true },
    run: async (db, a) => {
      const term = String(a.query).replace(/[%,()]/g, ' ');
      const [projects, tasks] = await Promise.all([
        db.from('projects').select('id,name,status').ilike('name', `%${term}%`).limit(20),
        db.from('tasks').select('id,title,status,due_date,project:projects(name)').or(`title.ilike.%${term}%,notes.ilike.%${term}%`).limit(40),
      ]);
      return { projects: must(projects), tasks: must(tasks) };
    },
  },
  {
    name: 'list_people',
    description: 'People who have signed in to Bravo Projects, with their roles.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: async (db) => must(await db.from('profiles').select('full_name,email,role,active').order('full_name')),
  },
  {
    name: 'create_task',
    description: 'Add a task to a project.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project id or part of its name' },
        title: { type: 'string' },
        due_date: date,
        assignee: { type: 'string', description: '"me", a name or an email' },
        notes: { type: 'string' },
        status: { type: 'string', enum: TASK_STATUS },
      },
      required: ['project', 'title'],
    },
    run: async (db, a, me) => {
      const p = await findProject(db, a.project);
      const row: Json = { project_id: p.id, title: a.title, due_date: a.due_date ?? null, notes: a.notes ?? null, status: a.status ?? 'todo' };
      const assignee = await personId(db, a.assignee, me);
      if (assignee !== undefined) row.assignee_id = assignee;
      return must(await db.from('tasks').insert(row).select('id,title,status,due_date').single());
    },
  },
  {
    name: 'update_task',
    description: 'Change a task: title, status (todo, doing, blocked, done), due date, assignee or notes.',
    inputSchema: {
      type: 'object',
      properties: { task_id: { type: 'string' }, title: { type: 'string' }, status: { type: 'string', enum: TASK_STATUS }, due_date: date, assignee: { type: 'string' }, notes: { type: 'string' } },
      required: ['task_id'],
    },
    run: async (db, a, me) => {
      const row: Json = {};
      for (const k of ['title', 'status', 'due_date', 'notes']) if (a[k] !== undefined) row[k] = a[k];
      if (a.status) row.completed_at = a.status === 'done' ? new Date().toISOString() : null;
      const assignee = await personId(db, a.assignee, me);
      if (assignee !== undefined) row.assignee_id = assignee;
      if (!Object.keys(row).length) throw new Error('Nothing to change.');
      const res = must(await db.from('tasks').update(row).eq('id', a.task_id as string).select('id,title,status,due_date'));
      if (!res.length) throw new Error('That task was not found, or your role cannot edit it.');
      return res[0];
    },
  },
  {
    name: 'update_project',
    description: `Change a project's details. Fields: ${PROJECT_FIELDS.join(', ')}. Dates are YYYY-MM-DD; status is one of ${PROJECT_STATUS.join(', ')}.`,
    inputSchema: {
      type: 'object',
      properties: { project: { type: 'string', description: 'Project id or part of its name' }, changes: { type: 'object', description: 'Field → new value' } },
      required: ['project', 'changes'],
    },
    run: async (db, a) => {
      const p = await findProject(db, a.project);
      const changes = (a.changes ?? {}) as Json;
      const bad = Object.keys(changes).filter((k) => !PROJECT_FIELDS.includes(k));
      if (bad.length) throw new Error(`These fields can't be changed here: ${bad.join(', ')}.`);
      const res = must(await db.from('projects').update(changes).eq('id', p.id).select('id,name,status,start_date,load_in_date,show_start,show_end,strike_date,venue,city'));
      if (!res.length) throw new Error('Your role cannot edit this project.');
      return res[0];
    },
  },
  {
    name: 'add_update',
    description: 'Post an update (comment) on a project, or on one of its tasks. It shows under your name in the app.',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, task_id: { type: 'string' }, body: { type: 'string' } }, required: ['project', 'body'] },
    run: async (db, a) => {
      const p = await findProject(db, a.project);
      return must(await db.from('comments').insert({ project_id: p.id, task_id: a.task_id ?? null, body: a.body }).select('id,created_at').single());
    },
  },
];

async function handle(msg: Json, db: SupabaseClient, me: Me): Promise<Json | null> {
  const id = msg.id as string | number | undefined;
  const method = msg.method as string;
  const params = (msg.params ?? {}) as Json;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  if (id === undefined) return null; // notification
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion as string;
      return ok({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'bravo-projects', title: 'Bravo Projects', version: '1.0.0' },
        instructions:
          "Bravo Projects holds Bravo Media's booked client jobs (projects), their tasks, dates and updates. Leads and pipeline are NOT here (they're in HubSpot). You act as the signed-in person and see only what their role allows. Prefer list_projects/get_project before changing anything, and confirm with the person before bulk changes.",
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params.name}` } };
      try {
        const out = await tool.run(db, (params.arguments ?? {}) as Json, me);
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: (e as Error).message }], isError: true });
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

export const onRequest = async ({ request }: Ctx) => {
  const origin = new URL(request.url).origin;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS' } });

  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return unauthorized(origin);

  const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await db.auth.getUser(token);
  if (userErr || !userData.user) return unauthorized(origin);

  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, { Allow: 'POST' });

  const profile = (await db.from('profiles').select('id,email,full_name,role,active').eq('id', userData.user.id).maybeSingle()).data;
  if (!profile || profile.active === false) return json({ error: 'forbidden', error_description: 'Your Bravo Projects account is not active.' }, 403);
  const me: Me = { id: profile.id, email: profile.email, full_name: profile.full_name, role: profile.role };

  let body: unknown;
  try { body = await request.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }

  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m as Json, db, me)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: cors });
  }
  const res = await handle(body as Json, db, me);
  return res ? json(res) : new Response(null, { status: 202, headers: cors });
};
