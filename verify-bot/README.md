# CraftCode verification bot

Posts a verification announcement with a button linking to the web verification
flow (`/verify/start`). The web flow handles Discord OAuth2, checks the user is
in the server, and grants the verified role.

## Run

1. Copy `.env.example` to `.env` and fill in:
   - `DISCORD_BOT_TOKEN` — the bot token.
   - `DISCORD_CLIENT_ID` — the application client ID.
   - `VERIFY_CHANNEL_ID` — the channel to post the announcement in.
   - `VERIFY_URL` — the web verification start URL.
2. `npm install`
3. `npm start` (or `bun run index.js`)

The bot logs in, posts the announcement to `VERIFY_CHANNEL_ID`, and stays
running. The actual verification and role grant happen in the web app
(`/verify/callback`), not in this bot.

## Note

The web flow (`/verify/start` and `/verify/callback`) runs as Cloudflare Pages
functions with `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, and
`DISCORD_CLIENT_ID` set as secrets. This bot only posts the announcement.