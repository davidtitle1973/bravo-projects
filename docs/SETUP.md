# One-time setup

About 30 minutes, done once by David (or another Bravo admin). Every account here is owned by Bravo. Claude never needs your passwords.

## Status (2026-12-17)

- [x] Supabase: organization **Bravo Media**, project **bravo-projects** (ref `cxpnwlvzrxtbeuaflhjx`, East US), setup SQL run, Site URL set. Free plan for the pilot.
- [x] Google sign-in client created in the existing Google Cloud project **Bravo Video Library**, audience **Internal** (only @bravomedia.com accounts). Switch the audience to External before inviting freelancers who use non-Bravo email.
- [ ] Google client ID and secret saved in Supabase (Authentication → Sign In / Providers → Google)
- [ ] Cloudflare Pages connected to this repo
- [ ] `projects` CNAME at GoDaddy

## 1. Supabase (the database), about 10 minutes

1. Go to [supabase.com](https://supabase.com) and sign up with your Bravo Google account.
2. Create an organization called **Bravo Media**, then a project called **bravo-projects**. Region: **East US (North Virginia)**. Save the database password in your password manager.
3. Start on the Free plan for the pilot. Upgrade to **Pro ($25/month)** before the whole team moves over, for daily backups and so it never pauses.
4. Open **SQL Editor → New query**, paste the whole of [`supabase/setup.sql`](../supabase/setup.sql), and press **Run**. It should finish with "Success. No rows returned".
5. Open **Project Settings → API** and copy two values for step 3: the **Project URL** and the **anon public** key. (The anon key is meant to be public. Do not copy the `service_role` key anywhere.)

## 2. Google sign-in, about 10 minutes

1. Go to [console.cloud.google.com](https://console.cloud.google.com) with your Bravo account and create a project called **Bravo Projects**.
2. **APIs & Services → OAuth consent screen:** choose **External** (so invited freelancers can sign in too; the database still refuses anyone who isn't Bravo or invited). App name "Bravo Projects", support email your Bravo address, and authorized domain `supabase.co` plus `bravomedia.com`. Only the basic email and profile scopes are needed, so no Google review is required. Publish the app.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.** Under *Authorized redirect URIs* add the callback URL shown in Supabase at **Authentication → Sign In / Providers → Google** (it looks like `https://<project>.supabase.co/auth/v1/callback`).
4. Copy the **Client ID** and **Client secret** into that Supabase Google provider page, turn it on, and save.
5. In Supabase **Authentication → URL Configuration**, set *Site URL* to `https://projects.bravomedia.com` and add `http://localhost:5173` as an extra redirect URL.

## 3. Hosting on Cloudflare Pages (free), about 10 minutes

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) with your Bravo account.
2. **Workers & Pages → Create → Pages → Connect to Git.** Connect GitHub and pick **davidtitle1973/bravo-projects**.
3. Build settings: framework preset **Vite** (or React), build command `npm run build`, output directory `dist`.
4. No environment variables are needed: the public Supabase URL and publishable key are in `.env.production`. Deploy.
5. **Custom domains → Set up a custom domain → `projects.bravomedia.com`.** Cloudflare shows a CNAME target (like `bravo-projects.pages.dev`).

## 4. The domain at GoDaddy, about 2 minutes

In GoDaddy **DNS** for bravomedia.com, add one record. Don't touch the existing records; the main website on Base44 keeps working.

| Type | Name | Value |
| --- | --- | --- |
| CNAME | projects | the `*.pages.dev` address Cloudflare showed |

## 5. First sign-in

Open https://projects.bravomedia.com and sign in with david@bravomedia.com. You're the first admin. Everyone else at Bravo can sign in right away as a Team member; change roles on the **People** page.

## Later (Phase 2): calendar invites and mail

A Google Workspace super admin approves the app's service account for Calendar and Gmail under **Admin console → Security → API controls → Domain-wide delegation**. Claude will prepare the exact client ID and scopes when that step comes.
