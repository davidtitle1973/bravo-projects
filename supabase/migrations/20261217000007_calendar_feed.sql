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
