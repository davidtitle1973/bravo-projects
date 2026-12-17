# Bravo Projects: rules for changing this code

- **Scope is booked work only.** Never add leads, pipeline, prospecting or business development features. Those live in HubSpot and Bravo HQ. A project enters this app once it is booked (for example a HubSpot deal marked Closed Won).
- **Design standard:** lovely, organized and intuitive, like great Apple software. Calm color (only for status and lateness), system font, inline editing, no confirm dialogs where undo or toast will do, works one-handed on a phone.
- **No financial data.** Never add contract values, costs, budgets, invoices, payments or balances to this app, its notes or the Claude connector. Money lives in QuickBooks and HubSpot; a project may keep its HubSpot deal link.
- **Access rules live in the database.** Any new table gets RLS policies in a new migration using the helpers `my_role()`, `is_staff()`, `can_view_project()`, `can_edit_project()`. Small-team rule (David, Dec 17): every signed-in Bravo person sees, adds and edits every project; only Admin manages people and settings and deletes projects; freelancers see only their own tasks.
- **Migrations:** add a new timestamped file in `supabase/migrations/`; never edit one that has shipped. Test against a scratch Postgres with an `auth` stub before opening a PR.
- **Every change ships as a pull request** that David reviews. Keep `npm run build` passing.
- Don't put secrets in the repo. The Supabase anon key and URL are public by design; service keys are not.
