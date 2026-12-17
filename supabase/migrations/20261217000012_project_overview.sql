-- A longer, structured overview for each project (client, agency, what Bravo makes,
-- where, key dates, scope, contacts by role, main docs). `summary` stays the one-line
-- description. Plain text with light formatting ("Label: value" lines, "- " bullets,
-- links), rendered by the app. No money, per CLAUDE.md.
alter table public.projects add column if not exists overview text;
comment on column public.projects.overview is 'Project overview: client, agency, deliverables, venue, dates, scope, contacts, main docs. No financial data.';
