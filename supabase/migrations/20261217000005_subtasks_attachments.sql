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
