-- Starting data. Safe to run more than once.

-- First admin. Other people are given roles in the app (People page).
insert into public.invites (email, role) values ('david@bravomedia.com', 'admin')
on conflict (email) do update set role = excluded.role;

-- Project templates: standard tasks, dated in days relative to the show/live date
insert into public.templates (name, description) values
  ('Trade show booth', 'Direct-to-client booth: design, exhibit house build, content, install, show, strike'),
  ('Projection mapping', 'Site survey, content, tech plan, install, test, show'),
  ('3D billboard', 'Anamorphic content for a digital billboard: specs, boards, animation, delivery'),
  ('Event activation', 'Brand experience at an event: concept, build, staffing, live, wrap')
on conflict (name) do nothing;

with t as (select id from public.templates where name = 'Trade show booth')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff call and confirm scope, budget and dates', -90, 1),
  ('Collect show rules, booth space and exhibitor deadlines', -85, 2),
  ('Booth design concept to client', -75, 3),
  ('Design approval from client', -60, 4),
  ('Exhibit house quote and build schedule confirmed', -55, 5),
  ('Order show services (power, rigging, internet, labor)', -45, 6),
  ('Content and screen files: first round to client', -40, 7),
  ('Content final approval', -21, 8),
  ('Hardware, screens and media players confirmed', -21, 9),
  ('Freight and shipping booked', -14, 10),
  ('Crew, travel and hotel booked', -14, 11),
  ('Certificate of insurance sent to show and venue', -10, 12),
  ('Load-in and install', -2, 13),
  ('Tech check and client walkthrough', -1, 14),
  ('Show days: on-site support', 0, 15),
  ('Strike and return freight', 3, 16),
  ('Final invoice sent', 7, 17),
  ('Wrap: photos, video and case study notes to marketing', 14, 18)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = 'Projection mapping')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff and creative brief', -60, 1),
  ('Site survey: measurements, sightlines, power, ambient light', -50, 2),
  ('Projector and media server plan', -45, 3),
  ('Permits and venue approvals', -40, 4),
  ('Storyboards to client', -35, 5),
  ('Animation first pass', -21, 6),
  ('Client review and revisions', -14, 7),
  ('Final render', -7, 8),
  ('Install and alignment', -2, 9),
  ('Night test and client sign-off', -1, 10),
  ('Show night', 0, 11),
  ('De-rig', 1, 12),
  ('Final invoice sent', 7, 13),
  ('Wrap: capture footage to marketing', 7, 14)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = '3D billboard')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff: confirm screen specs, resolution and loop length', -30, 1),
  ('Media owner file specs and delivery deadline confirmed', -28, 2),
  ('Style frames and boards to client', -24, 3),
  ('Animation first round', -16, 4),
  ('Client notes and revisions', -10, 5),
  ('Final files to media owner', -4, 6),
  ('Screen test on site', -2, 7),
  ('Flight starts', 0, 8),
  ('Capture on-site footage', 1, 9),
  ('Final invoice sent', 7, 10)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);

with t as (select id from public.templates where name = 'Event activation')
insert into public.template_tasks (template_id, title, offset_days, sort_order)
select t.id, x.title, x.offset_days, x.ord from t, (values
  ('Kickoff and confirm scope, budget and dates', -60, 1),
  ('Concept and floor plan to client', -45, 2),
  ('Vendor quotes and bookings', -35, 3),
  ('Content and graphics approved', -21, 4),
  ('Staffing and run of show', -10, 5),
  ('Certificate of insurance sent', -7, 6),
  ('Load-in and build', -1, 7),
  ('Event day', 0, 8),
  ('Strike', 1, 9),
  ('Final invoice sent', 7, 10),
  ('Wrap: photos and recap to marketing', 10, 11)
) as x(title, offset_days, ord)
where not exists (select 1 from public.template_tasks tt where tt.template_id = t.id);
