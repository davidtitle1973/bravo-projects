# Bravo Projects

Bravo's own project management app for **booked work only**: every confirmed job, its tasks, its team and its dates. No financial data: money stays in QuickBooks and HubSpot. Leads, pipeline and business development stay in HubSpot and Bravo HQ.

Staff sign in with their Bravo Google account. No Claude account is needed.

- **Frontend:** React + TypeScript (Vite), a static site hosted free on Cloudflare Pages at projects.bravomedia.com
- **Backend:** Supabase (Postgres, Google sign-in, row-level security). Access rules live in the database, so hidden fields never reach someone's browser.
- **Maintained by:** Claude, through pull requests that David reviews.

## What's in this first version (Phase 1 start)

- My Work: everything assigned to you, grouped Overdue / Today / Next 7 days / Later
- Projects: grouped by status (Booked, In production, Install, Live, Wrap, Complete, On hold)
- Project page: every key field edits in place; tasks; team; full change history
- Templates: Trade show booth, Projection mapping, 3D billboard, Event activation. Tasks are dated from the show date.
- Updates on every project with @mentions; an Inbox with a live unread count for mentions, assignments and updates on your tasks
- Click any task to open it: status, owner, due date, priority, notes, subtasks with progress, files (drag and drop, 50 MB each) and its own updates
- Files tab on each project
- Notifications by email (Resend) and Slack DM, plus 8 AM due/overdue nudges; each person can switch them off. Setup: docs/NOTIFICATIONS-SETUP.md
- Schedule: a timeline of every open job (production window, show days, load-in/strike, today line) and a month calendar with show days and task due dates
- "Add to my calendar": a private feed for Google or Apple Calendar with your projects' dates and your tasks
- Phone: bottom tab bar
- Board layout for projects (columns by status) and for tasks (To do, Doing, Blocked, Done) with drag and drop and Undo
- Filters (text, producer, client, time window, complete) and saved views, private or shared with the team
- Overview: counts by status, overdue/blocked/due-this-week, next 30 days on site, workload per person, and jobs missing a producer, client, show date or Drive folder
- Automations an admin can switch on or off: status changes reach the team, blocked tasks reach the producer, last subtask done, wrap checklist, and (off by default) date-driven Install/Live/Wrap moves
- People (admins): set roles, turn off access, invite freelancers
- ⌘K to find any project; works on a phone; installs to the home screen

Coming next: Monday import, Google Calendar invites, Slack and email alerts, Drive folders, HubSpot "deal won" creates a project.

## Docs

- [docs/SETUP.md](docs/SETUP.md): the one-time setup (Supabase, Google sign-in, Cloudflare, domain)
- [docs/ACCESS.md](docs/ACCESS.md): what each role can see and change
- [CLAUDE.md](CLAUDE.md): rules for whoever changes the code

## Local development

```
cp .env.example .env.local   # add the Supabase URL and anon key
npm install
npm run dev
```
