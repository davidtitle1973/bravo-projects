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
