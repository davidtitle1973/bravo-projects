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
