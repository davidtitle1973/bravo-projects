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
