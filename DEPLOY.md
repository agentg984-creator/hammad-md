# Hammad MD — Deploy guide (2026-12-08)

Bot is secured and ready to deploy. What is still missing is NOT code — it is
three accounts/inputs that only Hammad (or an agent with a live browser) can
provide. Do the steps in this order.

## 0. What is already done
- Security fixes (see `SECURITY-REPORT.md`): remote-code download removed,
  foreign MongoDB/newsletter JIDs removed, privileged LID + foreign API key
  removed, branding = Hammad MD, owner only `923193450969`.
- Local plugins: `.menu` / `.ping` in `plugins/`.
- Anti-ban guards in `lib/antiban.js` (1200 ms send gap, 20 sends/min,
  10 recipients/min, 3 s command cooldown, mass-send block).
- Image hosted: https://pomf2.lain.la/f/f4fwx6ge.jpg (in `config.js` + `app.json`).
- `BOT_API_KEY` generated and saved in `.env` (gitignored, never commit/share).
  Same key must be set as an env var on the host.
- `secure-proxy.js` (new): put it in front of the bot so the unauthenticated
  `/code`, `/list`, `/status`, `/connect`, `/active`, `/connect-all`,
  `/chreact`, `/vote`, `/notifyall` endpoints require the key. The pairing
  page (`lib/main.html`, also copied to `~/workspace/hammad-md/index.html`)
  reads the key from its own URL (`?key=...`) and forwards it to `/code`.

## 1. MongoDB Atlas (free M0) — NEEDS HAMMAD
Email given: `agentg984@gmail.com`. An agent cannot finish this alone:
signup needs email verification, and the connection string needs the DB
password Hammad chooses.
1. https://cloud.mongodb.com → Sign up with `agentg984@gmail.com` → verify email.
2. Build a Database → **M0 / Free** → region Mumbai (`ap-south-1`) or Singapore → Create (1–3 min).
3. Database Access → Add New Database User → Password auth → username
   `hammadmd-user` → Autogenerate Secure Password → **save it immediately** →
   role `readWriteAnyDatabase` → Add User.
4. Network Access → Add IP Address → Add Current IP Address (for local runs;
   for hosting later add `0.0.0.0/0` or the host IP) → Confirm.
5. Cluster → Connect → Drivers → Node.js → copy the connection string,
   replace `<password>` with the step-3 password (`@` → `%40`, `:` → `%3A`,
   `/` → `%2F`, `#` → `%23` if present).
6. Paste the full string into `.env` after `MONGODB_URL=` (local) and as an
   env var on the host. NEVER send it in plain chat or post it anywhere.

## 2. GitHub — NEEDS HAMMAD
`gh` on this machine is not authenticated; no repo exists yet.
1. github.com → **+ → New repository** → name `hammad-md` → Public →
   do NOT add README/.gitignore/license → Create.
   (Or in a terminal with a browser: `gh auth login`, then
   `gh repo create hammad-md --public --source=. --remote=origin --push`.)
2. From inside this project folder:
   `git config user.name "Hammad"` and `git config user.email "agentg984@gmail.com"`
   (optional, fixes the placeholder commit author), then
   `git remote add origin https://github.com/<username>/hammad-md.git`
   `git push -u origin main`
3. Expected URL: `https://github.com/<username>/hammad-md`
   `.env`, `session/`, `node_modules/` are gitignored and will NOT be pushed.

## 3. Hosting — after steps 1–2
Deploy the project as `hammad-md` (Railway / Heroku / a VPS — whichever
account Hammad has). On the host set env vars:
- `MONGODB_URL` = the Atlas string from step 1
- `BOT_API_KEY` = the key already in local `.env`
- `PORT` = the host's port (proxy listens here); bot itself runs on
  `BOT_PORT=8000` on localhost only.
Start TWO processes (or one Procfile with both):
- bot: `npm start`  (or `npm run start:pm2`)
- proxy: `node secure-proxy.js`
The public URL serves the pairing page. The OWNER opens it as
`https://<host>/?key=<BOT_API_KEY>` — visitors without the key cannot
generate a pairing code (proxy returns 401).

## 4. Test — Task E (number authorised)
Hammad confirmed 2026-12-08: `923193450969` IS his spare/extra number
("yehi number tha mery pass, faltu, is pr kro jo krna hai") — use it.
It is still the only number he has, so the ban warning stands: use the
anti-ban safeguards, keep usage normal, no spam/mass broadcast. No measure
can guarantee WhatsApp will never ban a number.
1. Open the live pairing page as `https://<host>/?key=<BOT_API_KEY>`,
   enter `923193450969`, get the code.
2. WhatsApp on that number → Linked Devices → Link with phone number →
   enter the code.
3. From the same number send `.menu` and `.ping` — menu must show
   "Hammad MD" + Hammad's picture; `.ping` must reply "Pong! Speed: … ms".
4. Confirm only `923193450969` can use owner-only commands.

## 5. Deliverables when live
- Website link: `https://<host>/` (pairing page)
- GitHub repo: `https://github.com/<username>/hammad-md`
- Bot: linked on `923193450969`, `.menu` / `.ping` verified.
