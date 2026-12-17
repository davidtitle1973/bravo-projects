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
