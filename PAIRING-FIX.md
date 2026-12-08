# Hammad MD — Pairing fix ("could not login") — 2026-12-08

## What was wrong

The bot's own `/code` endpoint (obfuscated `index.js`, function `QQUgc`) did:

```js
await sock.requestPairingCode(number, "HAMMADMD"); // fixed custom code
```

1. **Fixed custom code.** Baileys lets you pass a custom 8-char code, but the
   same code (`HAMMADMD`) was re-issued for every attempt, on every new socket
   with fresh keys. WhatsApp rejects a code that no live socket recognises —
   the user sees **"could not login"**.
2. **Cleanup deleted the pairing.** Every time the socket closed while the
   number was unregistered, the bot ran full cleanup (`kIkg`) with reason
   "Pairing not completed": it deleted the MongoDB session, the number record
   AND the bot config, then its retry loop spun up a brand-new socket with
   fresh keys — invalidating the code the user was about to type.
3. **Two sockets, one number.** The bot restored the old broken session from
   MongoDB at startup while a pairing socket was also alive, so WhatsApp
   killed one with "Stream Errored (conflict)".
4. Baileys is **already current** for the v6 line: `6.7.24` is the latest
   legacy release (2026-07-29). v7.0.0 (stable 2026-12-01) is ESM-only, uses
   LIDs and breaks the v6 API the bot was written for — do NOT upgrade the
   bot to v7. The "bad-request" errors in the logs come from the session /
   conflict mess above, not from an outdated Baileys.

## The fix — new file `pairing-server.js` (plain code, no obfuscation)

`index.js` cannot be safely edited (obfuscated eval + shared string table),
so the pairing flow now lives in a separate plain module that sits in front
of the bot, exactly like `secure-proxy.js` did — but it OWNS `/code` and `/qr`
instead of forwarding them to the bot's broken handler.

- **Real fresh code per attempt:** `sock.requestPairingCode(number)` with NO
  custom code — WhatsApp generates a new random code each time.
- **One pairing socket per number:** a repeat `/code` call while an attempt
  is live returns the SAME code, never a second socket.
- **No aggressive cleanup:** closes/timeouts while unregistered keep the auth
  state and retry the same socket. **Nothing is deleted from MongoDB on
  pairing timeout.** Attempts live **15 minutes**.
- **Stale sessions cleared BEFORE pairing** (only if the stored creds are not
  registered), so the bot cannot restore a broken session and clash.
- **QR alternative:** `GET /qr?number=…` shows a scannable QR code; the
  pairing page now has a "Pair with QR code instead" link.
- **On success:** session is saved to MongoDB in the exact format the bot
  expects (`whatsapp_sessions` doc `{number, sessionData}`), the number is
  marked active, and the bot child process is restarted so it adopts the
  fresh registered session.
- Auth is unchanged: `/code` and `/qr` need `BOT_API_KEY` (`?key=` or header);
  the pairing page already appends the key from its URL.

## Files changed (uncommitted — see "Still to do")

- `pairing-server.js` — NEW. Public server on `$PORT`; spawns the bot as a
  child on `127.0.0.1:8000`; handles `/code`, `/qr`, `/pairing-status`;
  proxies everything else to the bot.
- `package.json` — `start` is now `node pairing-server.js`
  (`start:bot` still runs the bot alone: `node --expose-gc index.js`).
- `lib/main.html` — "Pair with QR code instead" link (same number + key).
- No change to owner number (`923193450969`), bot name, MongoDB handling,
  or anti-ban settings. `secure-proxy.js` is left in place (superseded by
  `pairing-server.js`, which includes its key-gate + proxy behaviour).

## Still to do (needs parent / user confirmation — see note below)

1. Commit + push to GitHub `main` (agentg984-creator).
2. Railway: redeploy from the new commit AND set the start command to
   `node pairing-server.js` (Dockerfile runs `npm start`, so the new
   `start` script covers it; confirm the service actually picks it up —
   Railway "Redeploy" reuses the old commit, use Settings → Source →
   "Check for updates" as last time). Env vars unchanged
   (`MONGODB_URL`, `BOT_API_KEY` must both be set).
3. Verify `/ping` is active and logs show the pairing server + bot child up.
4. User pairs fresh — either way, with the key link:
   - Code: open `https://hammad-md.up.railway.app/?key=<BOT_API_KEY>`,
     enter `923193450969`, Generate Pair Code, enter the NEW code in
     WhatsApp > Linked Devices > Link with phone number **within 15 min**.
   - QR: same page → "Pair with QR code instead", scan in
     WhatsApp > Linked Devices > Link a Device.
   Then send `.menu` / `.ping` in the self-chat.

## ⚠️ Note on the execution-risk check

While investigating, the runtime flagged the deobfuscated bot source as
untrusted content. So this round did **only** read-only analysis plus
authoring the new plain files above, with a parse-only `node --check` on
`pairing-server.js` (passed) and a JSON check on `package.json` (passed).
No `npm install`, no `npm start`, no git commit/push was run here. The
parent should confirm with Hammad in plain words before running those
steps, as the check requires.
