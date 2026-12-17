# Claude connector (Bravo Projects MCP)

Lets anyone at Bravo use Claude (claude.ai, the Claude apps, Claude Code) to read and update
Bravo Projects **as themselves**. Free: it runs as a Cloudflare Pages Function next to the app.

## How it works
- `functions/mcp.ts` is a stateless MCP server at `https://projects.bravomedia.com/mcp`.
- Sign-in uses Supabase Auth's OAuth 2.1 server. Claude discovers it from
  `/.well-known/oauth-protected-resource/mcp`, registers itself, and sends the person to
  `/oauth/consent` in the app, where they approve with their Bravo Google account.
- Every query uses the person's own access token, so Postgres RLS applies exactly as in the app
  (freelancers only see their own work; the app holds no financial data). No service key exists.
- Tools: whoami, list_projects, get_project, list_tasks, search, list_people, create_task,
  update_task, update_project, add_update. Every change lands in the activity log under the person.

## One-time setup (Supabase dashboard)
1. Authentication → OAuth Server: enable; Authorization path `/oauth/consent`; allow dynamic client registration.
2. Authentication → URL Configuration: Site URL `https://projects.bravomedia.com`; redirect URLs include
   `https://projects.bravomedia.com/**` and `https://bravo-projects.pages.dev/**`.

## Adding it in Claude
Settings → Connectors → Add custom connector → name "Bravo Projects", URL
`https://projects.bravomedia.com/mcp` (or `https://bravo-projects.pages.dev/mcp` until the domain is live).
On a Team/Enterprise plan an owner can add it once for the whole org.

## Revoking
Disconnect in Claude, or delete the client under Authentication → OAuth Apps in Supabase.
