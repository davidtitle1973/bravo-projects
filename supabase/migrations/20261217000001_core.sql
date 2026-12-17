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
