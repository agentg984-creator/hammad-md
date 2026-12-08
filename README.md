# Hammad MD

WhatsApp bot (Baileys / Node.js). Owner: Hammad (`923193450969`).

## Start

```bash
npm install
npm start
```

Set `MONGODB_URL` as an environment variable (never write it in a file).
Pair a **spare** WhatsApp number — never your main number.

## ⚠️ Safe usage — read this before linking any number (anti-ban)

WhatsApp bans numbers that behave like spam. This bot has safeguards in
`lib/antiban.js`, but **no bot can guarantee WhatsApp will never ban a
number — a ban is WhatsApp's decision.**

Rules to keep the number as safe as possible:

- **Use a spare number, never your main number.**
- **Do not spam.** Do not send the same message to many people, do not
  message unknown numbers, and do not mass-broadcast.
- **Keep usage normal and human-paced:** a few chats, real conversations.
- **Do not expose this server publicly.** The `/code` pairing endpoint has
  no authentication — anyone who can reach the server could generate a
  pairing code for any number. Run it on localhost / behind a firewall, and
  never share the server URL.

## Anti-ban safeguards in the code

- `lib/antiban.js` — one paced send queue for every outgoing message
  (minimum 1.2 s between sends), max 20 sends and max 10 different chats
  per minute, outgoing text/caption truncated at 4000 chars, sends to
  `status@broadcast` / `@broadcast` / `@newsletter` blocked outright.
- `lib/antiban.js` `checkMassSend()` — sending to more than 5 chats at once
  is refused; sending to several chats needs the owner plus an explicit
  confirmation. There is no auto-send to unknown numbers.
- `lib/antiban.js` `shouldIgnoreMessage()` — the bot never replies to its
  own messages, other bots' messages, status updates, broadcast lists, or
  newsletter messages, so no auto-reply loops.
- `command.js` — every command is wrapped: ignored-message check plus a
  3-second per-sender, per-command cooldown (owner exempt from the
  cooldown only), so one user cannot trigger floods.
- `lib/connection.js` — `addConnectionFunctions()` installs the send queue
  on the connection, so all `conn.sendMessage()` calls go through it.
- `config.js` — `ANTI_BAN` limits and the safe-usage warning above.
- Already present before this change (not duplicated): `lib/groupevents.js`
  delays between group-event messages and skips the event on a 429 /
  rate-overlimit error; `lib/chatbot.js` tracks bot-sent and already-seen
  message IDs to avoid reply loops (note: that file is CommonJS in an ESM
  project, so the ESM guard in `lib/antiban.js` is the live one).
