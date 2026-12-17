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
