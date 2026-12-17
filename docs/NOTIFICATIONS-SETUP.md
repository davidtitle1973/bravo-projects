# Turning on email and Slack notifications

Everything runs inside Supabase on a 2-minute schedule. The app needs two keys, and both are stored in **Supabase Vault** (Project Settings → Vault → Add new secret). They never go in the repo or the browser. If a key is missing, that channel does nothing.

## Email (Resend, free up to 3,000 emails a month)

1. Sign in at resend.com with your Bravo Google login.
2. Go to **Domains → Add domain** and enter `notify.bravomedia.com` (the root bravomedia.com is held by another Resend team, so alerts use this subdomain). Resend shows 3 DNS records: a TXT `resend._domainkey.notify` (DKIM) and two CNAMEs, `send.notify` and `rsend.notify`. Add them in GoDaddy DNS for bravomedia.com. They don't touch the website or Google Workspace mail.
3. When Resend shows the domain as **Verified**, go to **API Keys → Create API key** (permission: Sending access, domain: notify.bravomedia.com).
4. In Supabase Vault, add a secret with the name `resend_api_key` and paste the key as its value.

Mail comes from `Bravo Projects <projects@notify.bravomedia.com>`. Each person gets one short digest of anything still unread in their Inbox after 5 minutes.

## Slack (a "Bravo Projects" app that sends direct messages)

1. Go to api.slack.com/apps → **Create New App → From a manifest**, pick the Bravo workspace, and paste:

```yaml
display_information:
  name: Bravo Projects
  description: Mentions, assignments and due dates from projects.bravomedia.com
  background_color: "#1d1d1f"
features:
  bot_user:
    display_name: Bravo Projects
    always_online: false
oauth_config:
  scopes:
    bot:
      - chat:write
      - users:read
      - users:read.email
settings:
  org_deploy_enabled: false
  socket_mode_enabled: false
```

2. Click **Install to Workspace**, then **Allow**.
3. Copy the **Bot User OAuth Token** (it starts with `xoxb-`). In Supabase Vault, add a secret with the name `slack_bot_token` and paste the token as its value.

Within an hour, the app matches each person's Bravo email to their Slack account. After that, items still unread after 2 minutes arrive as a direct message from Bravo Projects.

## Personal settings

Anyone can turn email or Slack off. Click your name at the bottom of the sidebar.

## What triggers a notification

- Someone @mentions you, and you can see that project.
- Someone assigns you a task.
- Someone posts an update on a task you own.
- 8 AM Eastern: tasks due tomorrow, and tasks that became overdue yesterday.
