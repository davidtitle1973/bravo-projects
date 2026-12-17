-- ONE-TIME SETUP: paste this whole file into Supabase > SQL Editor > New query, then Run.
-- It is the files in supabase/migrations plus supabase/seed.sql, in order.

-- Bravo Projects: core schema
-- Scope: BOOKED work only. No leads, pipeline or business development data lives here.
-- A project is created once work is booked (for example a HubSpot deal marked Closed Won).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('admin', 'finance', 'producer', 'member', 'freelancer');

create type public.project_status as enum (
  'booked', 'in_production', 'install', 'live', 'wrap', 'complete', 'on_hold'
);

create type public.task_status as enum ('todo', 'doing', 'blocked', 'done');

-- People who may sign in. Anyone with a @bravomedia.com Google account may sign in
-- as a team member; anyone else (freelancers, later clients) needs a row here first.
create table public.invites (
  email      text primary key check (email = lower(email)),
  role       public.app_role not null default 'member',
  invited_by uuid,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null unique,
  full_name  text,
  avatar_url text,
  role       public.app_role not null default 'member',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Clients and projects
-- ---------------------------------------------------------------------------
create table public.clients (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  hubspot_company_id text unique,
  created_at timestamptz not null default now()
);

create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  client_id       uuid references public.clients (id),
  agency_partner  text,
  status          public.project_status not null default 'booked',
  producer_id     uuid references public.profiles (id),
  venue           text,
  city            text,
  start_date      date,
  load_in_date    date,
  show_start      date,
  show_end        date,
  strike_date     date,
  drive_folder_url text,
  hubspot_deal_id text unique,
  monday_item_id  text unique,
  summary         text,
  custom          jsonb not null default '{}'::jsonb,  -- admin-defined fields
  created_by      uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Money lives in its own table so database rules can hide it completely
-- from team members and freelancers.
create table public.project_financials (
  project_id      uuid primary key references public.projects (id) on delete cascade,
  contract_value  numeric(12,2),
  budget_cost     numeric(12,2),
  actual_cost     numeric(12,2),
  invoiced        numeric(12,2),
  paid            numeric(12,2),
  deposit_due     date,
  quickbooks_customer_id text,
  notes           text,
  updated_at      timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  title      text,  -- role on this job, e.g. "Lead animator"
  primary key (project_id, user_id)
);

-- Admin-defined extra fields shown on every project (stored in projects.custom)
create table public.field_defs (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  label      text not null,
  kind       text not null check (kind in ('text', 'number', 'date', 'select', 'url', 'person')),
  options    jsonb not null default '[]'::jsonb,
  money      boolean not null default false,  -- hidden like financials when true
  sort_order int not null default 0
);

-- ---------------------------------------------------------------------------
-- Tasks, checklists, comments
-- ---------------------------------------------------------------------------
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  parent_id    uuid references public.tasks (id) on delete cascade,
  title        text not null,
  notes        text,
  assignee_id  uuid references public.profiles (id),
  due_date     date,
  status       public.task_status not null default 'todo',
  priority     smallint not null default 0 check (priority between 0 and 3),
  sort_order   double precision not null default 0,
  calendar_event_id text,
  created_by   uuid references public.profiles (id) default auth.uid(),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tasks_project_idx on public.tasks (project_id);
create index tasks_assignee_idx on public.tasks (assignee_id) where status <> 'done';

create table public.templates (
  id    uuid primary key default gen_random_uuid(),
  name  text not null unique,
  description text
);

-- offset_days is relative to the project's show_start (negative = before the show)
create table public.template_tasks (
  id          uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.templates (id) on delete cascade,
  title       text not null,
  offset_days int,
  sort_order  int not null default 0
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  task_id    uuid references public.tasks (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) default auth.uid(),
  body       text not null,
  created_at timestamptz not null default now()
);

-- Every change to projects, financials and tasks, field by field
create table public.activity (
  id          bigint generated always as identity primary key,
  project_id  uuid references public.projects (id) on delete cascade,
  table_name  text not null,
  row_id      uuid not null,
  action      text not null,
  changes     jsonb,
  actor_id    uuid default auth.uid(),
  at          timestamptz not null default now()
);
create index activity_project_idx on public.activity (project_id, at desc);

-- Bravo Projects: sign-in rules, access levels and change history
--
-- Roles (see docs/ACCESS.md):
--   admin      everything, including money, people and settings
--   finance    all projects and all money
--   producer   all projects; money on projects they produce; edits projects they produce or are on
--   member     projects they are on, no money; edits their own tasks
--   freelancer only tasks assigned to them, no money

-- ---------------------------------------------------------------------------
-- Sign-in: Bravo Google accounts, or an invite
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(new.email);
  v_role  public.app_role;
begin
  select role into v_role from public.invites where email = v_email;

  if v_role is null then
    if v_email like '%@bravomedia.com' then
      v_role := 'member';
    else
      raise exception 'Only Bravo accounts and invited people can sign in';
    end if;
  end if;

  insert into public.profiles (id, email, full_name, avatar_url, role)
  values (
    new.id,
    v_email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    v_role
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helpers (security definer so policies can read profiles without recursion)
-- ---------------------------------------------------------------------------
create or replace function public.my_role()
returns public.app_role
language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() and active $$;

create or replace function public.sees_all_projects()
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() in ('admin', 'finance', 'producer'), false) $$;

create or replace function public.on_project(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.project_members where project_id = p and user_id = auth.uid())
      or exists (select 1 from public.projects where id = p and producer_id = auth.uid())
$$;

create or replace function public.has_task_on(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.tasks where project_id = p and assignee_id = auth.uid()) $$;

create or replace function public.can_view_project(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select case public.my_role()
    when 'admin' then true
    when 'finance' then true
    when 'producer' then true
    when 'member' then public.on_project(p)
    when 'freelancer' then public.has_task_on(p)
    else false
  end
$$;

create or replace function public.can_edit_project(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select case public.my_role()
    when 'admin' then true
    when 'producer' then public.on_project(p)
    else false
  end
$$;

create or replace function public.can_see_money(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select case public.my_role()
    when 'admin' then true
    when 'finance' then true
    when 'producer' then exists (select 1 from public.projects where id = p and producer_id = auth.uid())
    else false
  end
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.invites            enable row level security;
alter table public.profiles           enable row level security;
alter table public.clients            enable row level security;
alter table public.projects           enable row level security;
alter table public.project_financials enable row level security;
alter table public.project_members    enable row level security;
alter table public.field_defs         enable row level security;
alter table public.tasks              enable row level security;
alter table public.templates          enable row level security;
alter table public.template_tasks     enable row level security;
alter table public.comments           enable row level security;
alter table public.activity           enable row level security;

-- invites: admins only
create policy invites_admin on public.invites
  for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- profiles: every signed-in person can see the team list (names, roles)
create policy profiles_read on public.profiles
  for select using (public.my_role() is not null);
create policy profiles_admin_write on public.profiles
  for update using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy profiles_self_name on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid() and role = public.my_role() and active);

-- clients: visible to anyone who can see projects; edited by producers and admins
create policy clients_read on public.clients
  for select using (public.my_role() is not null);
create policy clients_write on public.clients
  for all using (public.my_role() in ('admin', 'producer'))
  with check (public.my_role() in ('admin', 'producer'));

-- projects
create policy projects_read on public.projects
  for select using (public.can_view_project(id));
create policy projects_insert on public.projects
  for insert with check (public.my_role() in ('admin', 'producer'));
create policy projects_update on public.projects
  for update using (public.can_edit_project(id)) with check (public.can_edit_project(id));
create policy projects_delete on public.projects
  for delete using (public.my_role() = 'admin');

-- money
create policy fin_read on public.project_financials
  for select using (public.can_see_money(project_id));
create policy fin_write on public.project_financials
  for all using (public.can_see_money(project_id)) with check (public.can_see_money(project_id));

-- team on each project
create policy members_read on public.project_members
  for select using (public.can_view_project(project_id));
create policy members_write on public.project_members
  for all using (public.can_edit_project(project_id)) with check (public.can_edit_project(project_id));

-- custom field definitions
create policy fields_read on public.field_defs
  for select using (public.my_role() is not null);
create policy fields_admin on public.field_defs
  for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- tasks
create policy tasks_read on public.tasks
  for select using (
    case public.my_role()
      when 'freelancer' then assignee_id = auth.uid()
      else public.can_view_project(project_id)
    end
  );
create policy tasks_insert on public.tasks
  for insert with check (
    public.can_edit_project(project_id)
    or (public.my_role() = 'member' and public.on_project(project_id))
  );
create policy tasks_update on public.tasks
  for update using (
    public.can_edit_project(project_id) or assignee_id = auth.uid()
  ) with check (
    public.can_edit_project(project_id) or assignee_id = auth.uid()
  );
create policy tasks_delete on public.tasks
  for delete using (public.can_edit_project(project_id) or created_by = auth.uid());

-- templates
create policy templates_read on public.templates
  for select using (public.my_role() is not null);
create policy templates_write on public.templates
  for all using (public.my_role() in ('admin', 'producer'))
  with check (public.my_role() in ('admin', 'producer'));
create policy template_tasks_read on public.template_tasks
  for select using (public.my_role() is not null);
create policy template_tasks_write on public.template_tasks
  for all using (public.my_role() in ('admin', 'producer'))
  with check (public.my_role() in ('admin', 'producer'));

-- comments: anyone who can see the project (freelancers: only on their tasks)
create policy comments_read on public.comments
  for select using (
    case public.my_role()
      when 'freelancer' then task_id in (select id from public.tasks where assignee_id = auth.uid())
      else public.can_view_project(project_id)
    end
  );
create policy comments_insert on public.comments
  for insert with check (
    author_id = auth.uid() and (
      case public.my_role()
        when 'freelancer' then task_id in (select id from public.tasks where assignee_id = auth.uid())
        else public.can_view_project(project_id)
      end
    )
  );
create policy comments_own_edit on public.comments
  for update using (author_id = auth.uid()) with check (author_id = auth.uid());

-- activity: read-only for people who can see the project; money changes only for money roles
create policy activity_read on public.activity
  for select using (
    public.can_view_project(project_id)
    and (table_name <> 'project_financials' or public.can_see_money(project_id))
    and (public.my_role() <> 'freelancer'
         or (table_name = 'tasks' and row_id in (select id from public.tasks where assignee_id = auth.uid())))
  );

-- ---------------------------------------------------------------------------
-- Field-by-field change history and timestamps
-- ---------------------------------------------------------------------------
create or replace function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_diff jsonb := '{}'::jsonb;
  k text;
  v_project uuid;
  v_row uuid;
begin
  if tg_table_name = 'projects' then
    v_project := coalesce(new.id, old.id);
    v_row := v_project;
  elsif tg_table_name = 'project_financials' then
    v_project := coalesce((v_new ->> 'project_id')::uuid, (v_old ->> 'project_id')::uuid);
    v_row := v_project;
  else
    v_project := coalesce((v_new ->> 'project_id')::uuid, (v_old ->> 'project_id')::uuid);
    v_row := coalesce((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid);
  end if;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at', 'sort_order') and (v_new -> k) is distinct from (v_old -> k) then
        v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
      end if;
    end loop;
    if v_diff = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    v_diff := v_new;
  else
    v_diff := v_old;
  end if;

  insert into public.activity (project_id, table_name, row_id, action, changes)
  values (case when tg_op = 'DELETE' and tg_table_name = 'projects' then null else v_project end,
          tg_table_name, v_row, lower(tg_op), v_diff);

  return coalesce(new, old);
end;
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_table_name = 'tasks' then
    if new.status = 'done' and old.status <> 'done' then new.completed_at := now(); end if;
    if new.status <> 'done' then new.completed_at := null; end if;
  end if;
  return new;
end;
$$;

create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();
create trigger fin_touch before update on public.project_financials
  for each row execute function public.touch_updated_at();

create trigger projects_log after insert or update or delete on public.projects
  for each row execute function public.log_change();
create trigger fin_log after insert or update or delete on public.project_financials
  for each row execute function public.log_change();
create trigger tasks_log after insert or update or delete on public.tasks
  for each row execute function public.log_change();

-- New projects get an empty financials row so producers and finance can fill it in
create or replace function public.add_financials_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.project_financials (project_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger projects_add_fin after insert on public.projects
  for each row execute function public.add_financials_row();

-- Create a project's tasks from a template, dated from show_start
create or replace function public.apply_template(p_project uuid, p_template uuid)
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_show date;
  n int;
begin
  if not public.can_edit_project(p_project) then
    raise exception 'Not allowed';
  end if;
  select show_start into v_show from public.projects where id = p_project;
  insert into public.tasks (project_id, title, due_date, sort_order)
  select p_project, tt.title,
         case when v_show is not null and tt.offset_days is not null then v_show + tt.offset_days end,
         tt.sort_order
  from public.template_tasks tt
  where tt.template_id = p_template;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Starting data. Safe to run more than once.

-- First admin. Other people are given roles in the app (People page).
insert into public.invites (email, role) values ('david@bravomedia.com', 'admin')
on conflict (email) do update set role = excluded.role;

-- Project templates: standard tasks, dated in days relative to the show/live date
insert into public.templates (name, description) values
  ('Trade show booth', 'Direct-to-client booth: design, exhibit house build, content, install, show, strike'),
  ('Projection mapping', 'Site survey, content, tech plan, install, test, show'),
  ('3D billboard', 'Anamorphic content for a digital billboard: specs, boards, animation, delivery'),
  ('Event activation', 'Brand experience at an event: concept, build, staffing, live, wrap')
on conflict (name) do nothing;

with t as (select id from public.templates where name = 'Trade show booth')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff call and confirm scope, budget and dates', -90, 1),
  ('Collect show rules, booth space and exhibitor deadlines', -85, 2),
  ('Booth design concept to client', -75, 3),
  ('Design approval from client', -60, 4),
  ('Exhibit house quote and build schedule confirmed', -55, 5),
  ('Order show services (power, rigging, internet, labor)', -45, 6),
  ('Content and screen files: first round to client', -40, 7),
  ('Content final approval', -21, 8),
  ('Hardware, screens and media players confirmed', -21, 9),
  ('Freight and shipping booked', -14, 10),
  ('Crew, travel and hotel booked', -14, 11),
  ('Certificate of insurance sent to show and venue', -10, 12),
  ('Load-in and install', -2, 13),
  ('Tech check and client walkthrough', -1, 14),
  ('Show days: on-site support', 0, 15),
  ('Strike and return freight', 3, 16),
  ('Final invoice sent', 7, 17),
  ('Wrap: photos, video and case study notes to marketing', 14, 18)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = 'Projection mapping')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff and creative brief', -60, 1),
  ('Site survey: measurements, sightlines, power, ambient light', -50, 2),
  ('Projector and media server plan', -45, 3),
  ('Permits and venue approvals', -40, 4),
  ('Storyboards to client', -35, 5),
  ('Animation first pass', -21, 6),
  ('Client review and revisions', -14, 7),
  ('Final render', -7, 8),
  ('Install and alignment', -2, 9),
  ('Night test and client sign-off', -1, 10),
  ('Show night', 0, 11),
  ('De-rig', 1, 12),
  ('Final invoice sent', 7, 13),
  ('Wrap: capture footage to marketing', 7, 14)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = '3D billboard')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff: confirm screen specs, resolution and loop length', -30, 1),
  ('Media owner file specs and delivery deadline confirmed', -28, 2),
  ('Style frames and boards to client', -24, 3),
  ('Animation first round', -16, 4),
  ('Client notes and revisions', -10, 5),
  ('Final files to media owner', -4, 6),
  ('Screen test on site', -2, 7),
  ('Flight starts', 0, 8),
  ('Capture on-site footage', 1, 9),
  ('Final invoice sent', 7, 10)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = 'Event activation')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff and confirm scope, budget and dates', -60, 1),
  ('Concept and floor plan to client', -45, 2),
  ('Vendor quotes and bookings', -35, 3),
  ('Content and graphics approved', -21, 4),
  ('Staffing and run of show', -10, 5),
  ('Certificate of insurance sent', -7, 6),
  ('Load-in and build', -1, 7),
  ('Event day', 0, 8),
  ('Strike', 1, 9),
  ('Final invoice sent', 7, 10),
  ('Wrap: photos and recap to marketing', 10, 11)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

-- David, Dec 17: this app holds NO financial data. Money lives in QuickBooks and HubSpot.
-- Removes the financials table, money flags, the money helper and the Finance role's purpose,
-- and scrubs dollar amounts out of imported free text (Monday updates, notes, summaries).

-- 1) Financials table and everything hanging off it
drop trigger if exists projects_add_fin on public.projects;
drop function if exists public.add_financials_row();
delete from public.activity where table_name = 'project_financials';
drop table if exists public.project_financials cascade;

-- 2) Activity policy no longer needs the money check
drop policy if exists activity_read on public.activity;
create policy activity_read on public.activity
  for select using (
    public.can_view_project(project_id)
    and (public.my_role() <> 'freelancer'
         or (table_name = 'tasks' and row_id in (select id from public.tasks where assignee_id = auth.uid())))
  );
drop function if exists public.can_see_money(uuid);

-- 3) No money custom fields
alter table public.field_defs drop column if exists money;

-- 4) Finance role only existed for money. Postgres can't drop an enum value safely,
--    so anyone holding it becomes a team member and the app no longer offers it.
update public.profiles set role = 'member' where role = 'finance';
update public.invites  set role = 'member' where role = 'finance';

-- 5) Scrub dollar amounts and invoice numbers from free text brought in from Monday and other sources
create or replace function pg_temp.scrub(t text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(t, '\$\s?\d[\d,]*(\.\d+)?(\s?(k|K|m|M|MM)\y)?', '[amount removed]', 'g'),
           '\m(invoice|inv)\.?\s*(no\.?|number|#)?\s*#?\s*\d+', '[invoice removed]', 'gi')
$$;
update public.projects set summary = pg_temp.scrub(summary) where summary ~* '\$\s?\d|\minv';
update public.tasks    set notes   = pg_temp.scrub(notes)   where notes   ~* '\$\s?\d|\minv';
update public.comments set body    = pg_temp.scrub(body)    where body    ~* '\$\s?\d|\minv';

-- 6) Catch plural "Invoices 1234", bare Bravo invoice numbers (#4xxx) and the change history
create or replace function pg_temp.scrub2(t text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(pg_temp.scrub(t), '\minvoices?\s*#?\s*\d{3,}', '[invoice removed]', 'gi'),
           '#4\d{3}\M', '[invoice removed]', 'g')
$$;
update public.comments set body  = pg_temp.scrub2(body)  where body  ~* '\minvoices?\s*#?\s*\d{3,}|#4\d{3}\M';
update public.tasks    set notes = pg_temp.scrub2(notes) where notes ~* '\minvoices?\s*#?\s*\d{3,}|#4\d{3}\M';
update public.activity set changes = pg_temp.scrub2(changes::text)::jsonb where changes::text ~ '\$\s?\d|#4\d{3}';

-- Updates feed with @mentions, and an in-app inbox that later email/Slack delivery reads from.

-- 1) Mentions on updates (comments). The body keeps the readable "@Name"; ids live here.
alter table public.comments add column if not exists mentions uuid[] not null default '{}';
alter table public.comments add column if not exists edited_at timestamptz;

drop policy if exists comments_own_delete on public.comments;
create policy comments_own_delete on public.comments
  for delete using (author_id = auth.uid() or public.my_role() = 'admin');

-- 2) Inbox
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('mention', 'assigned', 'due_soon', 'overdue', 'update_on_my_task', 'status')),
  project_id  uuid references public.projects (id) on delete cascade,
  task_id     uuid references public.tasks (id) on delete cascade,
  comment_id  uuid references public.comments (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,
  title       text not null,
  body        text,
  read_at     timestamptz,
  emailed_at  timestamptz,
  slacked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index if not exists notifications_once_idx
  on public.notifications (user_id, kind, coalesce(comment_id, task_id, project_id));

alter table public.notifications enable row level security;
drop policy if exists notifications_own_read on public.notifications;
create policy notifications_own_read on public.notifications for select using (user_id = auth.uid());
drop policy if exists notifications_own_update on public.notifications;
create policy notifications_own_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notifications_own_delete on public.notifications;
create policy notifications_own_delete on public.notifications for delete using (user_id = auth.uid());
-- No insert policy: rows only come from the triggers below (security definer).

-- Only let people mark read, never rewrite a notification
create or replace function public.notifications_guard()
returns trigger language plpgsql as $$
begin
  if new.user_id <> old.user_id or new.title <> old.title or new.kind <> old.kind then
    raise exception 'notifications are read-only except read_at';
  end if;
  return new;
end $$;
drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before update on public.notifications
  for each row execute function public.notifications_guard();

-- 3) Who can see a project (used so nobody is notified about something they can't open)
create or replace function public.user_can_view_project(u uuid, p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case (select role from public.profiles where id = u and active)
    when 'admin' then true
    when 'producer' then true
    when 'finance' then true
    when 'member' then exists (select 1 from public.projects where id = p and producer_id = u)
                    or exists (select 1 from public.project_members where project_id = p and user_id = u)
    when 'freelancer' then exists (select 1 from public.tasks where project_id = p and assignee_id = u)
    else false
  end
$$;

-- 4) New update: notify each person mentioned, and the task's assignee
create or replace function public.notify_on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_project text;
  v_task text;
  v_assignee uuid;
  v_actor text;
  v_snip text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 160);
  u uuid;
begin
  select name into v_project from projects where id = new.project_id;
  select coalesce(full_name, email) into v_actor from profiles where id = new.author_id;
  if new.task_id is not null then
    select title, assignee_id into v_task, v_assignee from tasks where id = new.task_id;
  end if;

  foreach u in array coalesce(new.mentions, '{}') loop
    if u <> new.author_id and public.user_can_view_project(u, new.project_id) then
      insert into notifications (user_id, kind, project_id, task_id, comment_id, actor_id, title, body)
      values (u, 'mention', new.project_id, new.task_id, new.id, new.author_id,
              v_actor || ' mentioned you in ' || coalesce(v_task, v_project), v_snip)
      on conflict do nothing;
    end if;
  end loop;

  if v_assignee is not null and v_assignee <> new.author_id and not (v_assignee = any (coalesce(new.mentions, '{}'))) then
    insert into notifications (user_id, kind, project_id, task_id, comment_id, actor_id, title, body)
    values (v_assignee, 'update_on_my_task', new.project_id, new.task_id, new.id, new.author_id,
            v_actor || ' posted on ' || v_task, v_snip)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists comments_notify on public.comments;
create trigger comments_notify after insert on public.comments
  for each row execute function public.notify_on_comment();

-- 5) Task assigned to someone else: tell them
create or replace function public.notify_on_assign()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_project text;
  v_actor text;
begin
  if new.assignee_id is null or new.assignee_id = auth.uid() then return new; end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then return new; end if;
  select name into v_project from projects where id = new.project_id;
  select coalesce(full_name, email) into v_actor from profiles where id = auth.uid();
  delete from notifications where user_id = new.assignee_id and kind = 'assigned' and task_id = new.id;
  insert into notifications (user_id, kind, project_id, task_id, actor_id, title, body)
  values (new.assignee_id, 'assigned', new.project_id, new.id, auth.uid(),
          coalesce(v_actor, 'Someone') || ' assigned you ' || new.title,
          v_project || case when new.due_date is not null then ' · due ' || to_char(new.due_date, 'Mon FMDD') else '' end);
  return new;
end $$;
drop trigger if exists tasks_notify_assign on public.tasks;
create trigger tasks_notify_assign after insert or update of assignee_id on public.tasks
  for each row execute function public.notify_on_assign();

-- 6) Live updates in the app
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.comments; exception when duplicate_object then null; end;
  end if;
end $$;

-- Subtasks (tasks.parent_id already exists) and file attachments on projects and tasks.

-- 1) Whoever owns a task may break it into subtasks, even without project edit rights
create or replace function public.owns_task(t uuid, p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tasks where id = t and project_id = p and assignee_id = auth.uid())
$$;
drop policy if exists tasks_insert_subtask on public.tasks;
create policy tasks_insert_subtask on public.tasks
  for insert with check (parent_id is not null and public.owns_task(parent_id, project_id));
create index if not exists tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;

-- 2) Attachments: files live in the private Storage bucket "attachments" under <project_id>/<task_id or "project">/<uuid>-<name>
create table if not exists public.attachments (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  task_id     uuid references public.tasks (id) on delete cascade,
  path        text not null unique,
  name        text not null,
  size_bytes  bigint,
  mime_type   text,
  uploaded_by uuid not null references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists attachments_project_idx on public.attachments (project_id, created_at desc);
create index if not exists attachments_task_idx on public.attachments (task_id) where task_id is not null;

alter table public.attachments enable row level security;

-- Same reach as updates: anyone who can see the project; freelancers only on their own tasks
create or replace function public.can_see_task_or_project(p uuid, t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'freelancer' then t is not null and exists (select 1 from public.tasks where id = t and assignee_id = auth.uid())
    else public.can_view_project(p)
  end
$$;

drop policy if exists attachments_read on public.attachments;
create policy attachments_read on public.attachments
  for select using (public.can_see_task_or_project(project_id, task_id));
drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments
  for insert with check (uploaded_by = auth.uid() and public.can_see_task_or_project(project_id, task_id));
drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments
  for delete using (uploaded_by = auth.uid() or public.can_edit_project(project_id));

-- 3) Storage bucket and its rules (path's first folder is the project id, second is task id or "project")
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create or replace function public.attachment_path_ok(path text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := string_to_array(path, '/');
  p uuid; t uuid;
begin
  if array_length(parts, 1) <> 3 then return false; end if;
  begin
    p := parts[1]::uuid;
    t := case when parts[2] = 'project' then null else parts[2]::uuid end;
  exception when others then return false;
  end;
  if t is not null and not exists (select 1 from public.tasks where id = t and project_id = p) then return false; end if;
  return public.can_see_task_or_project(p, t);
end $$;

drop policy if exists attachments_obj_read on storage.objects;
create policy attachments_obj_read on storage.objects
  for select to authenticated using (bucket_id = 'attachments' and public.attachment_path_ok(name));
drop policy if exists attachments_obj_insert on storage.objects;
create policy attachments_obj_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'attachments' and public.attachment_path_ok(name));
drop policy if exists attachments_obj_delete on storage.objects;
create policy attachments_obj_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'attachments'
    and exists (select 1 from public.attachments a where a.path = storage.objects.name
                and (a.uploaded_by = auth.uid() or public.can_edit_project(a.project_id)))
  );

-- Notifications by email and Slack, plus daily "due tomorrow" / "overdue" nudges.
-- Everything runs inside Supabase (pg_cron + pg_net). API keys live in Supabase Vault,
-- never in the repo or the browser:
--   resend_api_key   (email via Resend, from projects@bravomedia.com)
--   slack_bot_token  (Slack app "Bravo Projects", scopes chat:write, users:read, users:read.email)
-- With a key missing, that channel simply does nothing.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- 1) Personal preferences
alter table public.profiles add column if not exists notify_email boolean not null default true;
alter table public.profiles add column if not exists notify_slack boolean not null default true;
alter table public.profiles add column if not exists slack_user_id text;

-- 2) Secrets helper (only callable by the database itself)
create or replace function public.app_secret(n text)
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = n limit 1
$$;
revoke all on function public.app_secret(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.app_secret(text) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.app_secret(text) from authenticated'; end if;
end $$;

create or replace function public.app_link(project uuid, task uuid)
returns text language sql immutable as $$
  select 'https://projects.bravomedia.com/projects/' || project || coalesce('?task=' || task, '')
$$;

-- 3) Daily nudges: due tomorrow, and the first morning a task is overdue
create or replace function public.notify_due()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; c integer;
begin
  insert into notifications (user_id, kind, project_id, task_id, title, body)
  select t.assignee_id, 'due_soon', t.project_id, t.id, 'Due tomorrow: ' || t.title, p.name
  from tasks t join projects p on p.id = t.project_id
  where t.assignee_id is not null and t.status <> 'done'
    and t.due_date = (now() at time zone 'America/New_York')::date + 1
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;

  insert into notifications (user_id, kind, project_id, task_id, title, body)
  select t.assignee_id, 'overdue', t.project_id, t.id, 'Overdue: ' || t.title, p.name || ' · was due ' || to_char(t.due_date, 'Mon FMDD')
  from tasks t join projects p on p.id = t.project_id
  where t.assignee_id is not null and t.status <> 'done'
    and t.due_date = (now() at time zone 'America/New_York')::date - 1
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;
  return n;
end $$;

-- 4) Email: one short digest per person, for items still unread after 5 minutes
create or replace function public.html_escape(t text)
returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

create or replace function public.deliver_email()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  key text := public.app_secret('resend_api_key');
  r record;
  sent integer := 0;
  rows_html text;
  subj text;
begin
  if key is null then return 0; end if;
  for r in
    select pr.id, pr.email, pr.full_name,
           array_agg(n.id order by n.created_at) as ids,
           count(*) as cnt,
           (array_agg(n.title order by n.created_at))[1] as first_title
    from notifications n join profiles pr on pr.id = n.user_id
    where n.read_at is null and n.emailed_at is null and pr.active and pr.notify_email
      and n.created_at < now() - interval '5 minutes'
      and n.created_at > now() - interval '3 days'
    group by pr.id
  loop
    select string_agg(format(
      '<tr><td style="padding:14px 0;border-top:1px solid #eee"><a href="%s" style="color:#1d1d1f;text-decoration:none;font-weight:600">%s</a>%s</td></tr>',
      public.app_link(n.project_id, n.task_id), public.html_escape(n.title),
      case when n.body is not null then '<div style="color:#6e6e73;margin-top:3px">' || public.html_escape(n.body) || '</div>' else '' end
    ), '' order by n.created_at)
    into rows_html
    from notifications n where n.id = any (r.ids);

    subj := case when r.cnt = 1 then r.first_title else r.cnt || ' updates in Bravo Projects' end;

    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
      body := jsonb_build_object(
        'from', 'Bravo Projects <projects@bravomedia.com>',
        'to', jsonb_build_array(r.email),
        'subject', subj,
        'html', '<div style="font-family:-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;font-size:15px;color:#1d1d1f;max-width:520px">'
             || '<table style="width:100%;border-collapse:collapse">' || rows_html || '</table>'
             || '<p style="color:#a1a1a6;font-size:12px;margin-top:24px">Open <a href="https://projects.bravomedia.com/inbox" style="color:#0071e3">your Inbox</a> to see everything. You can turn these emails off from your name in the app.</p></div>'
      )
    );
    update notifications set emailed_at = now() where id = any (r.ids);
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- 5) Slack: a direct message from the Bravo Projects app, sooner (after 2 minutes unread)
create table if not exists public.slack_lookups (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  request_id bigint not null,
  asked_at   timestamptz not null default now()
);
alter table public.slack_lookups enable row level security; -- no policies: database-only

create or replace function public.slack_lookup()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare tok text := public.app_secret('slack_bot_token'); p record; n integer := 0;
begin
  if tok is null then return 0; end if;
  for p in
    select pr.id, pr.email from profiles pr
    where pr.active and pr.slack_user_id is null
      and not exists (select 1 from slack_lookups l where l.profile_id = pr.id and l.asked_at > now() - interval '1 day')
  loop
    insert into slack_lookups (profile_id, request_id)
    values (p.id, net.http_get(
      url := 'https://slack.com/api/users.lookupByEmail',
      params := jsonb_build_object('email', p.email),
      headers := jsonb_build_object('Authorization', 'Bearer ' || tok)))
    on conflict (profile_id) do update set request_id = excluded.request_id, asked_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.slack_collect()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare n integer;
begin
  update profiles pr set slack_user_id = (r.content::jsonb -> 'user' ->> 'id')
  from slack_lookups l join net._http_response r on r.id = l.request_id
  where pr.id = l.profile_id and pr.slack_user_id is null
    and r.status_code = 200 and (r.content::jsonb ->> 'ok')::boolean;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.deliver_slack()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  tok text := public.app_secret('slack_bot_token');
  r record;
  sent integer := 0;
  lines text;
begin
  if tok is null then return 0; end if;
  for r in
    select pr.id, pr.slack_user_id, array_agg(n.id order by n.created_at) as ids
    from notifications n join profiles pr on pr.id = n.user_id
    where n.read_at is null and n.slacked_at is null and pr.active and pr.notify_slack and pr.slack_user_id is not null
      and n.created_at < now() - interval '2 minutes'
      and n.created_at > now() - interval '1 day'
    group by pr.id
  loop
    select string_agg(format('• <%s|%s>%s', public.app_link(n.project_id, n.task_id),
                             replace(replace(replace(n.title, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
                             coalesce(E'\n   _' || replace(replace(replace(left(n.body, 140), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '_', '')),
                      E'\n' order by n.created_at)
    into lines from notifications n where n.id = any (r.ids);

    perform net.http_post(
      url := 'https://slack.com/api/chat.postMessage',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Content-Type', 'application/json; charset=utf-8'),
      body := jsonb_build_object('channel', r.slack_user_id, 'text', lines, 'unfurl_links', false)
    );
    update notifications set slacked_at = now() where id = any (r.ids);
    sent := sent + 1;
  end loop;
  return sent;
end $$;

revoke all on function public.deliver_email(), public.deliver_slack(), public.slack_lookup(), public.slack_collect(), public.notify_due() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.deliver_email(), public.deliver_slack(), public.slack_lookup(), public.slack_collect(), public.notify_due() from anon, authenticated';
  end if;
end $$;

-- 6) Schedule (times are UTC; 13:00 UTC is 8 AM in New York in winter)
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname like 'bravo-%';
  perform cron.schedule('bravo-deliver', '*/2 * * * *', 'select public.slack_collect(); select public.deliver_slack(); select public.deliver_email();');
  perform cron.schedule('bravo-slack-lookup', '17 * * * *', 'select public.slack_lookup();');
  perform cron.schedule('bravo-due', '0 13 * * *', 'select public.notify_due();');
end $$;

-- Personal calendar feed (subscribe once in Google Calendar / Apple Calendar).
-- Each person gets a secret, revocable token. The feed shows what they can see:
-- show dates, load-ins and strikes of their projects, plus tasks assigned to them.

create table if not exists public.calendar_feeds (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  token      text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
alter table public.calendar_feeds enable row level security;
drop policy if exists calendar_feeds_own on public.calendar_feeds;
create policy calendar_feeds_own on public.calendar_feeds
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Called by the /cal/<token>.ics endpoint with the public key; the token is the only credential.
create or replace function public.calendar_feed(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  u uuid;
  who text;
begin
  if p_token is null or length(p_token) < 24 then return null; end if;
  select f.user_id, coalesce(p.full_name, p.email) into u, who
  from calendar_feeds f join profiles p on p.id = f.user_id
  where f.token = p_token and p.active;
  if u is null then return null; end if;

  return jsonb_build_object(
    'name', who,
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pr.id, 'name', pr.name, 'status', pr.status, 'venue', pr.venue, 'city', pr.city,
        'load_in', pr.load_in_date, 'show_start', pr.show_start, 'show_end', pr.show_end, 'strike', pr.strike_date))
      from projects pr
      where pr.status <> 'complete'
        and (pr.producer_id = u or exists (select 1 from project_members m where m.project_id = pr.id and m.user_id = u)
             or (select role from profiles where id = u) = 'admin')
        and public.user_can_view_project(u, pr.id)
        and coalesce(pr.show_start, pr.load_in_date, pr.strike_date) is not null), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due', t.due_date, 'done', t.status = 'done',
                                          'project_id', t.project_id, 'project', pr.name))
      from tasks t join projects pr on pr.id = t.project_id
      where t.assignee_id = u and t.due_date is not null and t.due_date > current_date - 60), '[]'::jsonb)
  );
end $$;
grant execute on function public.calendar_feed(text) to anon, authenticated;

-- Saved views: a named set of filters and a layout (list/board) on the Projects page.
-- Private by default; "shared" makes it appear for everyone (only its owner can change it).
create table if not exists public.saved_views (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  page       text not null default 'projects' check (page in ('projects', 'schedule', 'tasks')),
  name       text not null check (length(name) between 1 and 60),
  config     jsonb not null default '{}',
  shared     boolean not null default false,
  sort_order double precision not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists saved_views_user_idx on public.saved_views (user_id, page);
alter table public.saved_views enable row level security;
drop policy if exists saved_views_read on public.saved_views;
create policy saved_views_read on public.saved_views
  for select using (user_id = auth.uid() or (shared and public.my_role() is not null and public.my_role() <> 'freelancer'));
drop policy if exists saved_views_write on public.saved_views;
create policy saved_views_write on public.saved_views
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Simple automations: built-in "when this happens, do that" rules that an admin can switch on or off.

create table if not exists public.automations (
  key         text primary key,
  title       text not null,
  description text not null,
  enabled     boolean not null default true,
  sort_order  smallint not null default 0,
  updated_by  uuid references public.profiles (id),
  updated_at  timestamptz not null default now()
);
alter table public.automations enable row level security;
drop policy if exists automations_read on public.automations;
create policy automations_read on public.automations for select using (public.my_role() is not null and public.my_role() <> 'freelancer');
drop policy if exists automations_admin on public.automations;
create policy automations_admin on public.automations for update using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

insert into public.automations (key, title, description, enabled, sort_order) values
  ('status_notify',   'Status changes reach the team',       'When a project changes status, tell its producer and everyone on its team.', true, 1),
  ('blocked_notify',  'Blocked tasks reach the producer',    'When a task is marked Blocked, tell the project''s producer.', true, 2),
  ('subtasks_done',   'Finished subtasks close the loop',    'When the last subtask is done, tell the owner of the parent task.', true, 3),
  ('wrap_checklist',  'Wrap checklist',                      'When a project moves to Wrap, add the standard wrap tasks (once), assigned to the producer and due within a week.', true, 4),
  ('install_from_loadin', 'Install starts on load-in day',   'On the load-in date, move a project from Booked or In production to Install.', false, 5),
  ('live_on_show',    'Live on the first show day',          'On the first show day, move a project to Live; the day after the last show day, move it to Wrap.', false, 6)
on conflict (key) do nothing;

create or replace function public.automation_on(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.automations where key = k), false)
$$;

-- More kinds of notification
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('mention', 'assigned', 'due_soon', 'overdue', 'update_on_my_task', 'status', 'blocked', 'subtasks_done'));
-- Status changes can happen more than once per project: make that kind repeatable
drop index if exists notifications_once_idx;
create unique index if not exists notifications_once_idx
  on public.notifications (user_id, kind, coalesce(comment_id, task_id, project_id))
  where kind not in ('status', 'blocked');

-- 1) Project status changes
create or replace function public.auto_project_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor text;
  v_label text := initcap(replace(new.status::text, '_', ' '));
  w record;
  i integer := 0;
begin
  if new.status is not distinct from old.status then return new; end if;
  select coalesce(full_name, email) into v_actor from profiles where id = auth.uid();

  if public.automation_on('status_notify') then
    insert into notifications (user_id, kind, project_id, actor_id, title, body)
    select u, 'status', new.id, auth.uid(), new.name || ' is now ' || v_label, coalesce(v_actor || ' changed it', 'Changed automatically')
    from (select new.producer_id as u union select user_id from project_members where project_id = new.id) x
    where u is not null and u is distinct from auth.uid() and public.user_can_view_project(u, new.id);
  end if;

  if new.status = 'wrap' and public.automation_on('wrap_checklist')
     and not exists (select 1 from tasks where project_id = new.id and title = 'Strike photos and video to Drive') then
    for w in select * from (values
      ('Strike photos and video to Drive', 2),
      ('Return rentals and confirm pickups', 3),
      ('Archive project files to Drive', 5),
      ('Wrap notes: what went well, what to change', 5),
      ('Client thank-you and case study request', 7)) as t(title, d)
    loop
      i := i + 1;
      insert into tasks (project_id, title, assignee_id, due_date, sort_order, created_by)
      values (new.id, w.title, new.producer_id, current_date + w.d,
              coalesce((select max(sort_order) from tasks where project_id = new.id), 0) + i, auth.uid());
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists projects_auto_status on public.projects;
create trigger projects_auto_status after update of status on public.projects
  for each row execute function public.auto_project_status();

-- 2) Task blocked, and last subtask done
create or replace function public.auto_task_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_project record;
  v_parent record;
  v_actor text;
begin
  if new.status is not distinct from old.status then return new; end if;
  select coalesce(full_name, email) into v_actor from profiles where id = auth.uid();

  if new.status = 'blocked' and public.automation_on('blocked_notify') then
    select id, name, producer_id into v_project from projects where id = new.project_id;
    if v_project.producer_id is not null and v_project.producer_id is distinct from auth.uid() then
      insert into notifications (user_id, kind, project_id, task_id, actor_id, title, body)
      values (v_project.producer_id, 'blocked', new.project_id, new.id, auth.uid(), 'Blocked: ' || new.title,
              v_project.name || coalesce(' · marked by ' || v_actor, ''));
    end if;
  end if;

  if new.status = 'done' and new.parent_id is not null and public.automation_on('subtasks_done')
     and not exists (select 1 from tasks where parent_id = new.parent_id and status <> 'done' and id <> new.id) then
    select id, title, assignee_id into v_parent from tasks where id = new.parent_id;
    if v_parent.assignee_id is not null and v_parent.assignee_id is distinct from auth.uid() then
      insert into notifications (user_id, kind, project_id, task_id, actor_id, title, body)
      values (v_parent.assignee_id, 'subtasks_done', new.project_id, v_parent.id, auth.uid(),
              'All subtasks done: ' || v_parent.title, 'Ready to close out?')
      on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tasks_auto_status on public.tasks;
create trigger tasks_auto_status after update of status on public.tasks
  for each row execute function public.auto_task_status();

-- 3) Date-driven status moves (daily, if switched on)
create or replace function public.auto_daily_status()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; c integer; today date := (now() at time zone 'America/New_York')::date;
begin
  if public.automation_on('install_from_loadin') then
    update projects set status = 'install' where load_in_date = today and status in ('booked', 'in_production');
    get diagnostics c = row_count; n := n + c;
  end if;
  if public.automation_on('live_on_show') then
    update projects set status = 'live' where show_start = today and status in ('booked', 'in_production', 'install');
    get diagnostics c = row_count; n := n + c;
    update projects set status = 'wrap' where coalesce(show_end, show_start) = today - 1 and status = 'live';
    get diagnostics c = row_count; n := n + c;
  end if;
  return n;
end $$;
revoke all on function public.auto_daily_status() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.auto_daily_status() from anon, authenticated'; end if;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobname) from cron.job where jobname = 'bravo-auto-status';
    perform cron.schedule('bravo-auto-status', '5 11 * * *', 'select public.auto_daily_status();');
  end if;
end $$;

-- Send alert emails from the notify.bravomedia.com subdomain (verified in Resend), so they
-- don't depend on the root domain, which another Resend team already holds.

create or replace function public.deliver_email()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  key text := public.app_secret('resend_api_key');
  r record;
  sent integer := 0;
  rows_html text;
  subj text;
begin
  if key is null then return 0; end if;
  for r in
    select pr.id, pr.email, pr.full_name,
           array_agg(n.id order by n.created_at) as ids,
           count(*) as cnt,
           (array_agg(n.title order by n.created_at))[1] as first_title
    from notifications n join profiles pr on pr.id = n.user_id
    where n.read_at is null and n.emailed_at is null and pr.active and pr.notify_email
      and n.created_at < now() - interval '5 minutes'
      and n.created_at > now() - interval '3 days'
    group by pr.id
  loop
    select string_agg(format(
      '<tr><td style="padding:14px 0;border-top:1px solid #eee"><a href="%s" style="color:#1d1d1f;text-decoration:none;font-weight:600">%s</a>%s</td></tr>',
      public.app_link(n.project_id, n.task_id), public.html_escape(n.title),
      case when n.body is not null then '<div style="color:#6e6e73;margin-top:3px">' || public.html_escape(n.body) || '</div>' else '' end
    ), '' order by n.created_at)
    into rows_html
    from notifications n where n.id = any (r.ids);

    subj := case when r.cnt = 1 then r.first_title else r.cnt || ' updates in Bravo Projects' end;

    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
      body := jsonb_build_object(
        'from', 'Bravo Projects <projects@notify.bravomedia.com>',
        'to', jsonb_build_array(r.email),
        'subject', subj,
        'html', '<div style="font-family:-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;font-size:15px;color:#1d1d1f;max-width:520px">'
             || '<table style="width:100%;border-collapse:collapse">' || rows_html || '</table>'
             || '<p style="color:#a1a1a6;font-size:12px;margin-top:24px">Open <a href="https://projects.bravomedia.com/inbox" style="color:#0071e3">your Inbox</a> to see everything. You can turn these emails off from your name in the app.</p></div>'
      )
    );
    update notifications set emailed_at = now() where id = any (r.ids);
    sent := sent + 1;
  end loop;
  return sent;
end $$;
revoke all on function public.deliver_email() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.deliver_email() from anon, authenticated'; end if;
end $$;

-- pg_net only accepts the exact Content-Type "application/json"; the charset suffix made every
-- Slack send fail (and, since one cron job runs both, blocked the email digest too).
create or replace function public.deliver_slack()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  tok text := public.app_secret('slack_bot_token');
  r record;
  sent integer := 0;
  lines text;
begin
  if tok is null then return 0; end if;
  for r in
    select pr.id, pr.slack_user_id, array_agg(n.id order by n.created_at) as ids
    from notifications n join profiles pr on pr.id = n.user_id
    where n.read_at is null and n.slacked_at is null and pr.active and pr.notify_slack and pr.slack_user_id is not null
      and n.created_at < now() - interval '2 minutes'
      and n.created_at > now() - interval '1 day'
    group by pr.id
  loop
    select string_agg(format('• <%s|%s>%s', public.app_link(n.project_id, n.task_id),
                             replace(replace(replace(n.title, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
                             coalesce(E'\n   _' || replace(replace(replace(left(n.body, 140), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '_', '')),
                      E'\n' order by n.created_at)
    into lines from notifications n where n.id = any (r.ids);

    perform net.http_post(
      url := 'https://slack.com/api/chat.postMessage',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Content-Type', 'application/json'),
      body := jsonb_build_object('channel', r.slack_user_id, 'text', lines, 'unfurl_links', false)
    );
    update notifications set slacked_at = now() where id = any (r.ids);
    sent := sent + 1;
  end loop;
  return sent;
end $$;
revoke all on function public.deliver_slack() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.deliver_slack() from anon, authenticated'; end if;
end $$;

-- Small-team access (David, 12-17): every signed-in Bravo person (Admin, Producer, Team member)
-- can see, add and edit every project and its tasks. Admin alone manages people and settings
-- and deletes projects. Freelancers still see only the tasks assigned to them.

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() in ('admin', 'producer', 'member'), false) $$;

create or replace function public.sees_all_projects()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_staff() $$;

create or replace function public.can_view_project(p uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select case
    when public.is_staff() then true
    when public.my_role() = 'freelancer' then public.has_task_on(p)
    else false
  end
$$;

create or replace function public.can_edit_project(p uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_staff() $$;

-- Same rule for "may this person be notified about this project"
create or replace function public.user_can_view_project(u uuid, p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case (select role from public.profiles where id = u and active)
    when 'admin' then true
    when 'producer' then true
    when 'member' then true
    when 'finance' then true
    when 'freelancer' then exists (select 1 from public.tasks where project_id = p and assignee_id = u)
    else false
  end
$$;

drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects
  for insert with check (public.is_staff());

drop policy if exists clients_write on public.clients;
create policy clients_write on public.clients
  for all using (public.is_staff()) with check (public.is_staff());

drop policy if exists templates_write on public.templates;
create policy templates_write on public.templates
  for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists template_tasks_write on public.template_tasks;
create policy template_tasks_write on public.template_tasks
  for all using (public.is_staff()) with check (public.is_staff());
