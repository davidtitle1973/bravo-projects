# Access levels

Rules are enforced in the database (`supabase/migrations/*_access.sql`), not just hidden in the interface.

| Role | Sees | Can change |
| --- | --- | --- |
| Admin | Every project | Everything, plus people, roles, automations, and deleting projects |
| Producer | Every project | Add and edit any project, its tasks, team and files |
| Team member | Every project | Add and edit any project, its tasks, team and files |
| Freelancer | Only tasks assigned to them (and the project name) | Those tasks |

Bravo is a small team, so everyone signed in with a Bravo account works on every project (David, Dec 17). Producer and Team member differ only as a label (Producer is who leads a job).

Sign-in: any `@bravomedia.com` Google account joins as a Team member. Anyone else must be invited first (People page). Admins change roles on the People page. Turning off a person's access keeps their history.

Every change to a project or its tasks is recorded field by field in Activity.

The app holds **no financial data** (contract values, costs, invoices, payments). Those stay in QuickBooks and HubSpot; a project keeps only its HubSpot deal link. The old Finance role is retired and its people became Team members.
