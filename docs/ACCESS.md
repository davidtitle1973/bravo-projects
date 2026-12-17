# Access levels

Rules are enforced in the database (`supabase/migrations/*_access.sql`), not just hidden in the interface.

| Role | Sees | Can change |
| --- | --- | --- |
| Admin | Everything, including all money, people and settings | Everything |
| Finance | All projects and all money | Money fields on any project |
| Producer | All projects; money on projects they produce | Projects they produce or are on: fields, tasks, team |
| Team member | Projects they're on, without money | Their own tasks; can add tasks on their projects |
| Freelancer | Only tasks assigned to them (and the project name) | Those tasks |

Sign-in: any `@bravomedia.com` Google account joins as a Team member. Anyone else must be invited first (People page). Admins change roles on the People page. Turning off a person's access keeps their history.

Every change to a project, its money or its tasks is recorded field by field in Activity. Money changes are only visible to people who can see money.
