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
