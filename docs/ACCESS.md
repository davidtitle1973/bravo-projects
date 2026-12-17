# Access levels

Rules are enforced in the database (`supabase/migrations/*_access.sql`), not just hidden in the interface.

| Role | Sees | Can change |
| --- | --- | --- |
| Admin | Everything, including people and settings | Everything |
| Producer | All projects | Projects they produce or are on: fields, tasks, team |
| Team member | Projects they're on | Their own tasks; can add tasks on their projects |
| Freelancer | Only tasks assigned to them (and the project name) | Those tasks |

Sign-in: any `@bravomedia.com` Google account joins as a Team member. Anyone else must be invited first (People page). Admins change roles on the People page. Turning off a person's access keeps their history.

Every change to a project or its tasks is recorded field by field in Activity.

The app holds **no financial data** (contract values, costs, invoices, payments). Those stay in QuickBooks and HubSpot; a project keeps only its HubSpot deal link. The old Finance role is retired and its people became Team members.
