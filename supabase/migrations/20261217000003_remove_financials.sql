-- David, Dec 17: this app holds NO financial data. Money lives in QuickBooks and HubSpot.
-- Removes the financials table, money flags, the money helper and the Finance role's purpose,
-- and scrubs dollar amounts out of imported free text (Monday updates, notes, summaries).

-- 1) Financials table and everything hanging off it
drop trigger if exists projects_add_fin on public.projects;
drop function if exists public.add_financials_row();
delete from public.activity where table_name = 'project_financials';
drop table if exists public.project_financials cascade;

-- 2) Activity policy no longer needs the money check
drop policy if exists activity_read on public.activity;
create policy activity_read on public.activity
  for select using (
    public.can_view_project(project_id)
    and (public.my_role() <> 'freelancer'
         or (table_name = 'tasks' and row_id in (select id from public.tasks where assignee_id = auth.uid())))
  );
drop function if exists public.can_see_money(uuid);

-- 3) No money custom fields
alter table public.field_defs drop column if exists money;

-- 4) Finance role only existed for money. Postgres can't drop an enum value safely,
--    so anyone holding it becomes a team member and the app no longer offers it.
update public.profiles set role = 'member' where role = 'finance';
update public.invites  set role = 'member' where role = 'finance';

-- 5) Scrub dollar amounts and invoice numbers from free text brought in from Monday and other sources
create or replace function pg_temp.scrub(t text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(t, '\$\s?\d[\d,]*(\.\d+)?(\s?(k|K|m|M|MM)\y)?', '[amount removed]', 'g'),
           '\m(invoice|inv)\.?\s*(no\.?|number|#)?\s*#?\s*\d+', '[invoice removed]', 'gi')
$$;
update public.projects set summary = pg_temp.scrub(summary) where summary ~* '\$\s?\d|\minv';
update public.tasks    set notes   = pg_temp.scrub(notes)   where notes   ~* '\$\s?\d|\minv';
update public.comments set body    = pg_temp.scrub(body)    where body    ~* '\$\s?\d|\minv';

-- 6) Catch plural "Invoices 1234", bare Bravo invoice numbers (#4xxx) and the change history
create or replace function pg_temp.scrub2(t text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(pg_temp.scrub(t), '\minvoices?\s*#?\s*\d{3,}', '[invoice removed]', 'gi'),
           '#4\d{3}\M', '[invoice removed]', 'g')
$$;
update public.comments set body  = pg_temp.scrub2(body)  where body  ~* '\minvoices?\s*#?\s*\d{3,}|#4\d{3}\M';
update public.tasks    set notes = pg_temp.scrub2(notes) where notes ~* '\minvoices?\s*#?\s*\d{3,}|#4\d{3}\M';
update public.activity set changes = pg_temp.scrub2(changes::text)::jsonb where changes::text ~ '\$\s?\d|#4\d{3}';
