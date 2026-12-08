// pairing-server.js — Hammad MD (written 2026-12-08, NEW plain file.
// No code copied from the original obfuscated bot.)
//
// WHY IT EXISTS — the pairing bug:
// The bot's own /code endpoint (obfuscated index.js) calls Baileys
// requestPairingCode(number, "HAMMADMD") — a FIXED custom code. WhatsApp
// rejects that code with "could not login" once it has been used, or once
// the socket that registered it is replaced. Worse, every time the socket
// closes while the number is unregistered, the bot runs a full cleanup that
// DELETES the session, the number record and the bot config ("Pairing not
// completed"), and its retry loop spins up a brand-new socket with fresh
// keys — which invalidates the code the user is about to type in. The user
// therefore types a code that no live socket recognises.
//
// THE FIX (this file):
// 1. A REAL fresh code per attempt: requestPairingCode(number) with NO
//    custom code, so Baileys/WA generates a new random 8-char code.
// 2. ONE pairing socket per number: a repeat /code call while an attempt is
//    live returns the SAME code instead of spawning a second socket.
// 3. NO aggressive cleanup: on close/timeout while unregistered we keep the
//    auth state and the code, and retry the same socket. Nothing is deleted
//    from MongoDB on pairing timeout. Attempts live 15 minutes.
// 4. Stale sessions are cleared BEFORE pairing starts (only when the stored
//    creds are NOT registered), so the main bot cannot restore a broken
//    session and clash with the pairing socket ("Stream Errored (conflict)").
// 5. QR pairing as an alternative: GET /qr?number=... shows a QR code.
// 6. On successful pairing ("open") the session is saved to MongoDB in the
//    exact format the bot expects, and the bot child process is restarted so
//    it adopts the fresh registered session.
//
// HOW IT RUNS:
//   Internet -> this server (public $PORT, Railway)
//             -> bot child process (node --expose-gc index.js, PORT=8000)
//   /code and /qr are handled HERE (never forwarded to the bot's broken
//   /code). Everything else is proxied to the bot on 127.0.0.1:8000.
//   Sensitive paths require BOT_API_KEY (?key=... or x-bot-api-key header),
//   exactly like secure-proxy.js did. The pairing page already appends the
//   key from its own URL, so the owner opens https://<host>/?key=<KEY>.
//
// RUN (Railway): set start command to `node pairing-server.js`.
// The bot child inherits MONGODB_URL / BOT_API_KEY from the environment.
// Requires: MONGODB_URL and BOT_API_KEY in the environment.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { MongoClient } from 'mongodb';
import QRCode from 'qrcode';
import makeWASocket, {
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    Browsers,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    delay,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import config from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_PORT = Number(process.env.PORT || 8080);
const BOT_PORT = Number(process.env.BOT_PORT || 8000);
const API_KEY = process.env.BOT_API_KEY || '';
const MONGODB_URL = process.env.MONGODB_URL || '';
const PAIRING_TTL_MS = 15 * 60 * 1000; // pairing attempts live 15 minutes
const CODE_RETRY_DELAY_MS = 1500;

if (!API_KEY) {
    console.error('[pairing-server] FATAL: BOT_API_KEY is not set. Refusing to start without a key.');
    process.exit(1);
}
if (!MONGODB_URL) {
    console.error('[pairing-server] FATAL: MONGODB_URL is not set. Refusing to start without a database.');
    process.exit(1);
}

// ---------------------------------------------------------------------------
// MongoDB (same database / collections / document shape as the bot)
//   whatsapp_sessions: { number, sessionData: <creds.json>, lastUpdated, createdAt }
//   active_numbers:    { number, addedAt, lastActive }
//   bot_configs:       { number, config, lastUpdated, createdAt }
// ---------------------------------------------------------------------------
let mongoDb = null;
async function getDb() {
    if (mongoDb) return mongoDb;
    const client = new MongoClient(MONGODB_URL);
    await client.connect();
    mongoDb = client.db(config.DB_NAME || 'hammadmd');
    console.log('[pairing-server] ✅ MongoDB connected');
    return mongoDb;
}
const digitsOnly = (n) => String(n || '').replace(/[^0-9]/g, '');

async function loadStoredSession(number) {
    try {
        const db = await getDb();
        const doc = await db.collection(config.COLLECTIONS.SESSIONS).findOne({ number });
        return doc && doc.sessionData && typeof doc.sessionData === 'object' ? doc.sessionData : null;
    } catch {
        return null;
    }
}
async function saveSession(number, creds) {
    const db = await getDb();
    await db.collection(config.COLLECTIONS.SESSIONS).updateOne(
        { number },
        { $set: { number, sessionData: creds, lastUpdated: new Date(), createdAt: new Date() } },
        { upsert: true }
    );
}
async function deleteStoredSession(number) {
    const db = await getDb();
    await db.collection(config.COLLECTIONS.SESSIONS).deleteOne({ number });
}
async function markNumberActive(number) {
    const db = await getDb();
    await db.collection(config.COLLECTIONS.NUMBERS).updateOne(
        { number },
        { $set: { number, addedAt: new Date(), lastActive: new Date() } },
        { upsert: true }
    );
}
async function unmarkNumberActive(number) {
    const db = await getDb();
    await db.collection(config.COLLECTIONS.NUMBERS).deleteOne({ number });
}

// ---------------------------------------------------------------------------
// Bot child process (the original bot, on localhost only)
// ---------------------------------------------------------------------------
let botChild = null;
function startBot() {
    botChild = spawn('node', ['--expose-gc', 'index.js'], {
        cwd: __dirname,
        env: { ...process.env, PORT: String(BOT_PORT) },
        stdio: 'inherit',
    });
    botChild.on('exit', (code, signal) => {
        console.log(`[pairing-server] Bot child exited (${code ?? signal}); restarting in 3s…`);
        botChild = null;
        setTimeout(startBot, 3000);
    });
    console.log('[pairing-server] Bot child started on 127.0.0.1:' + BOT_PORT);
}
function restartBot() {
    if (!botChild) return startBot();
    console.log('[pairing-server] Restarting bot so it adopts the fresh paired session…');
    botChild.removeAllListeners('exit');
    botChild.kill('SIGTERM');
    setTimeout(startBot, 2000);
}

// ---------------------------------------------------------------------------
// Pairing attempts — one live Baileys socket per number, max 15 minutes.
// ---------------------------------------------------------------------------
// attempt = {
//   number, sock, code, qr, qrDataUrl, createdAt, expiresAt,
//   status: 'waiting' | 'connected' | 'expired', timer
// }
const attempts = new Map();

function sessionDir(number) {
    return path.join(__dirname, `session_${number}`);
}

async function clearStaleUnregisteredSession(number) {
    // Only clear when the stored creds are NOT registered. A registered
    // session is a working login and must never be touched here.
    const stored = await loadStoredSession(number);
    if (stored && stored.registered) return false;
    if (stored) await deleteStoredSession(number);
    await unmarkNumberActive(number);
    try {
        fs.rmSync(sessionDir(number), { recursive: true, force: true });
    } catch { /* already gone */ }
    return true;
}

async function createAttempt(number, mode) {
    // mode: 'code' | 'qr'
    const existing = attempts.get(number);
    if (existing && existing.status === 'waiting' && Date.now() < existing.expiresAt) {
        return existing; // same live attempt — same code / same QR, no 2nd socket
    }
    if (existing) await closeAttempt(number, 'replaced');

    await clearStaleUnregisteredSession(number);

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir(number));
    let version;
    try {
        version = (await fetchLatestBaileysVersion()).version;
    } catch {
        version = undefined; // Baileys falls back to its built-in version
    }
    const logger = pino({ level: 'silent' });
    const sock = makeWASocket({
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
        printQRInTerminal: false,
        logger,
        version,
        browser: Browsers.macOS('Safari'),
        syncFullHistory: false,
    });

    const attempt = {
        number, sock, mode,
        code: null, qr: null, qrDataUrl: null,
        status: 'waiting',
        createdAt: Date.now(),
        expiresAt: Date.now() + PAIRING_TTL_MS,
        timer: null,
    };
    attempts.set(number, attempt);

    // Persist creds on every update — same format the bot reads back.
    sock.ev.on('creds.update', async () => {
        try {
            await saveCreds();
            const credsPath = path.join(sessionDir(number), 'creds.json');
            if (fs.existsSync(credsPath)) {
                const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
                await saveSession(number, creds);
            }
        } catch (e) {
            console.log('[pairing-server] saveSession error:', e.message);
        }
    });

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr && mode === 'qr' && !attempt.qr) {
            attempt.qr = qr;
            try {
                attempt.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 1 });
            } catch { /* QR image is best-effort; the text fallback remains */ }
            console.log(`[pairing-server] QR ready for ${number}`);
        }
        if (connection === 'open') {
            attempt.status = 'connected';
            console.log(`[pairing-server] ✅ Paired and connected: ${number}`);
            try {
                await saveCreds();
                const credsPath = path.join(sessionDir(number), 'creds.json');
                if (fs.existsSync(credsPath)) {
                    await saveSession(number, JSON.parse(fs.readFileSync(credsPath, 'utf8')));
                }
                await markNumberActive(number);
            } catch (e) {
                console.log('[pairing-server] post-pair save error:', e.message);
            }
            // Give the socket a moment to settle, then hand the fresh
            // registered session to the main bot by restarting it.
            setTimeout(() => {
                closeAttempt(number, 'connected').catch(() => {});
                restartBot();
            }, 3000);
            return;
        }
        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            // 401/403/404/419 = logged out / bad session: drop the attempt
            // (the stored creds are dead) but NEVER delete the bot config.
            if ([401, 403, 404, 419].includes(code)) {
                console.log(`[pairing-server] Socket closed logged-out (${code}) for ${number}; clearing stale session only.`);
                await deleteStoredSession(number);
                await closeAttempt(number, 'logged-out');
                return;
            }
            // Any other close while still unregistered (e.g. transient
            // network/conflict): do NOT delete anything, do NOT give up.
            // Re-create the socket with the SAME auth state/keys so the
            // pairing code stays valid, until the 15-minute window ends.
            if (attempt.status === 'waiting' && Date.now() < attempt.expiresAt) {
                console.log(`[pairing-server] Pairing socket closed (${code ?? 'unknown'}) for ${number}; retrying same auth state…`);
                await delay(3000);
                if (attempt.status !== 'waiting' || Date.now() >= attempt.expiresAt) return;
                try {
                    const { state: s2, saveCreds: sc2 } = await useMultiFileAuthState(sessionDir(number));
                    const sock2 = makeWASocket({
                        auth: { creds: s2.creds, keys: makeCacheableSignalKeyStore(s2.keys, logger) },
                        printQRInTerminal: false,
                        logger,
                        version,
                        browser: Browsers.macOS('Safari'),
                        syncFullHistory: false,
                    });
                    attempt.sock = sock2;
                    wireSocket(number, attempt, sock2, sc2, logger, version);
                    if (mode === 'code' && !attempt.code) await requestCode(attempt);
                } catch (e) {
                    console.log('[pairing-server] pairing socket retry failed:', e.message);
                }
            }
        }
    });

    // Expire after 15 minutes. The socket is closed, but nothing is deleted
    // from MongoDB — the user can simply generate a new code.
    attempt.timer = setTimeout(() => {
        if (attempt.status === 'waiting') {
            attempt.status = 'expired';
            console.log(`[pairing-server] Pairing attempt expired for ${number} (15 min, no login). Nothing was deleted.`);
            closeAttempt(number, 'expired').catch(() => {});
        }
    }, PAIRING_TTL_MS);
    attempt.timer.unref?.();

    // Ask WhatsApp for the code once the socket is connecting.
    if (mode === 'code') await requestCode(attempt);
    return attempt;
}

// (Re-)wire connection.update/creds.update handlers on a replacement socket.
function wireSocket(number, attempt, sock, saveCreds, logger, version) {
    sock.ev.on('creds.update', async () => {
        try {
            await saveCreds();
            const credsPath = path.join(sessionDir(number), 'creds.json');
            if (fs.existsSync(credsPath)) {
                await saveSession(number, JSON.parse(fs.readFileSync(credsPath, 'utf8')));
            }
        } catch { /* best-effort */ }
    });
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr && attempt.mode === 'qr' && !attempt.qr) {
            attempt.qr = qr;
            try {
                attempt.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 1 });
            } catch { /* best-effort */ }
        }
        if (connection === 'open') {
            attempt.status = 'connected';
            console.log(`[pairing-server] ✅ Paired and connected: ${number}`);
            try {
                await saveCreds();
                const credsPath = path.join(sessionDir(number), 'creds.json');
                if (fs.existsSync(credsPath)) {
                    await saveSession(number, JSON.parse(fs.readFileSync(credsPath, 'utf8')));
                }
                await markNumberActive(number);
            } catch { /* best-effort */ }
            setTimeout(() => {
                closeAttempt(number, 'connected').catch(() => {});
                restartBot();
            }, 3000);
        }
        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            if ([401, 403, 404, 419].includes(code)) {
                await deleteStoredSession(number);
                await closeAttempt(number, 'logged-out');
            }
            // Other closes: leave the attempt alone; the main loop above
            // (or a fresh /code call) will retry. Never delete on timeout.
        }
    });
}

async function requestCode(attempt) {
    // NO custom code: WhatsApp generates a fresh random code for this
    // socket. Re-using one fixed code across sockets is what WhatsApp
    // rejected with "could not login".
    for (let i = 0; i < 3; i++) {
        try {
            await delay(CODE_RETRY_DELAY_MS);
            const code = await attempt.sock.requestPairingCode(attempt.number);
            attempt.code = code;
            console.log(`[pairing-server] Pairing code issued for ${attempt.number}: ${code}`);
            return code;
        } catch (e) {
            const msg = String(e?.message || e);
            if (msg.includes('Connection Closed') && i < 2) continue;
            throw e;
        }
    }
    throw new Error('Failed to generate pairing code');
}

async function closeAttempt(number, reason) {
    const attempt = attempts.get(number);
    if (!attempt) return;
    attempts.delete(number);
    if (attempt.timer) clearTimeout(attempt.timer);
    try {
        attempt.sock.ev.removeAllListeners();
        attempt.sock.ws?.close();
    } catch { /* already closed */ }
    console.log(`[pairing-server] Pairing attempt closed for ${number} (${reason}).`);
}

// ---------------------------------------------------------------------------
// HTTP server: /code + /qr handled here, everything else proxied to the bot.
// ---------------------------------------------------------------------------
const SENSITIVE = new Set([
    '/list', '/status', '/connect', '/active',
    '/connect-all', '/chreact', '/vote', '/notifyall',
]);
function isSensitive(pathname) {
    if (SENSITIVE.has(pathname)) return true;
    for (const p of SENSITIVE) if (pathname.startsWith(p + '/')) return true;
    return false;
}
function requireKey(req, url) {
    const key = url.searchParams.get('key') || req.headers['x-bot-api-key'] || '';
    return key === API_KEY;
}
function sendJson(res, status, obj) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
}

function proxyToBot(req, res, url) {
    const fwd = http.request(
        {
            host: '127.0.0.1',
            port: BOT_PORT,
            path: req.url,
            method: req.method,
            headers: { ...req.headers, host: `127.0.0.1:${BOT_PORT}` },
        },
        (up) => {
            res.writeHead(up.statusCode, up.headers);
            up.pipe(res);
        }
    );
    fwd.on('error', (e) => sendJson(res, 502, { error: 'bot server unreachable', detail: String(e.message) }));
    req.pipe(fwd);
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    // --- Pairing code (handled here, NOT by the bot's broken /code) ---
    if (pathname === '/code' && req.method === 'GET') {
        if (!requireKey(req, url)) return sendJson(res, 401, { error: 'unauthorized' });
        const number = digitsOnly(url.searchParams.get('number'));
        if (!number || number.length < 10) {
            return sendJson(res, 400, { error: 'Number parameter is required (with country code, e.g. 923193450969)' });
        }
        try {
            const stored = await loadStoredSession(number);
            if (stored && stored.registered) {
                return sendJson(res, 200, { status: 'already_connected', message: 'This number is already connected', number });
            }
            const attempt = await createAttempt(number, 'code');
            if (attempt.status === 'connected') {
                return sendJson(res, 200, { status: 'already_connected', message: 'This number is already connected', number });
            }
            if (!attempt.code) return sendJson(res, 503, { error: 'Failed to generate pairing code', message: 'Please try again' });
            return sendJson(res, 200, {
                code: attempt.code,
                number,
                status: 'waiting',
                expiresInSeconds: Math.max(0, Math.round((attempt.expiresAt - Date.now()) / 1000)),
                message: 'Enter this code in WhatsApp > Linked Devices > Link with phone number. Code is valid for 15 minutes.',
            });
        } catch (e) {
            console.error('[pairing-server] /code error:', e.message);
            return sendJson(res, 503, { error: 'Failed to generate pairing code', message: 'Please try again or check your number format' });
        }
    }

    // --- QR pairing (alternative to the code) ---
    if (pathname === '/qr' && req.method === 'GET') {
        if (!requireKey(req, url)) return sendJson(res, 401, { error: 'unauthorized' });
        const number = digitsOnly(url.searchParams.get('number'));
        if (!number || number.length < 10) {
            return sendJson(res, 400, { error: 'Number parameter is required (with country code)' });
        }
        try {
            const stored = await loadStoredSession(number);
            if (stored && stored.registered) {
                res.writeHead(200, { 'content-type': 'text/html' });
                return res.end('<h2>Hammad MD</h2><p>This number is already connected.</p>');
            }
            const attempt = await createAttempt(number, 'qr');
            if (attempt.status === 'connected') {
                res.writeHead(200, { 'content-type': 'text/html' });
                return res.end('<h2>Hammad MD</h2><p>This number is already connected.</p>');
            }
            // Wait up to 20s for WhatsApp to send the QR, then show the page
            // (it auto-refreshes until the QR arrives).
            const started = Date.now();
            while (!attempt.qrDataUrl && Date.now() - started < 20000 && attempt.status === 'waiting') {
                await delay(500);
            }
            res.writeHead(200, { 'content-type': 'text/html' });
            if (!attempt.qrDataUrl) {
                return res.end(`<h2>Hammad MD</h2><p>Generating QR… please refresh in a few seconds.</p><script>setTimeout(()=>location.reload(),3000)</script>`);
            }
            return res.end(
                `<html><head><title>Hammad MD — Pair with QR</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>` +
                `<body style="background:#0a0a0f;color:#fff;font-family:sans-serif;text-align:center;padding:40px 20px">` +
                `<h2>Hammad MD</h2><p>Scan this QR in WhatsApp &gt; Linked Devices &gt; Link a Device</p>` +
                `<img src="${attempt.qrDataUrl}" style="width:320px;max-width:90vw;background:#fff;padding:12px;border-radius:16px">` +
                `<p style="opacity:.7">Number: ${number} &nbsp;•&nbsp; QR refreshes automatically &nbsp;•&nbsp; valid 15 minutes</p>` +
                `<script>setTimeout(()=>location.reload(),20000)</script></body></html>`
            );
        } catch (e) {
            console.error('[pairing-server] /qr error:', e.message);
            return sendJson(res, 503, { error: 'Failed to generate QR', message: 'Please try again' });
        }
    }

    // --- Pairing status ---
    if (pathname === '/pairing-status' && req.method === 'GET') {
        const number = digitsOnly(url.searchParams.get('number'));
        const attempt = number ? attempts.get(number) : null;
        const stored = number ? await loadStoredSession(number) : null;
        return sendJson(res, 200, {
            number: number || null,
            registered: Boolean(stored && stored.registered),
            attempt: attempt ? { status: attempt.status, hasCode: Boolean(attempt.code), hasQr: Boolean(attempt.qr) } : null,
        });
    }

    // --- Sensitive bot endpoints still need the key ---
    if (isSensitive(pathname)) {
        if (!requireKey(req, url)) return sendJson(res, 401, { error: 'unauthorized' });
    }

    // --- Everything else: the bot's own server (pairing page, /ping, …) ---
    return proxyToBot(req, res, url);
});

server.listen(PUBLIC_PORT, () => {
    console.log(`[pairing-server] Hammad MD pairing server listening on :${PUBLIC_PORT}, bot on 127.0.0.1:${BOT_PORT}`);
    console.log('[pairing-server] /code and /qr issue REAL fresh pairing codes (no fixed code). Attempts live 15 minutes.');
});

startBot();
getDb().catch((e) => console.error('[pairing-server] MongoDB connect failed:', e.message));

process.on('SIGTERM', () => {
    console.log('[pairing-server] SIGTERM — shutting down.');
    try { botChild?.kill('SIGTERM'); } catch { /* ignore */ }
    process.exit(0);
});
process.on('SIGINT', () => {
    try { botChild?.kill('SIGTERM'); } catch { /* ignore */ }
    process.exit(0);
});
