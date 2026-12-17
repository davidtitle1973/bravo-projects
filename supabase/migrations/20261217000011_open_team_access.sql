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
