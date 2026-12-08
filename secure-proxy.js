// secure-proxy.js — Hammad MD (written 2026-12-08, new file, no code from the
// original project). Run this INSTEAD of exposing the bot's own port.
//
// WHY IT EXISTS: the bot's own web server (obfuscated index.js) has
// unauthenticated endpoints — /code, /list, /status, /connect, /active,
// /connect-all — and anyone who can reach the port can generate a WhatsApp
// pairing code for ANY number. Editing that dispatcher is unsafe (obfuscated
// eval), so the fix is a reverse proxy in front of it:
//
//   Internet  ->  this proxy (PORT, default 8080, public)
//             ->  bot server on http://127.0.0.1:8000 (localhost only)
//
// RULES:
// - GET / (pairing page) is public.
// - Sensitive paths (/code, /list, /status, /connect, /active, /connect-all,
//   /chreact, /vote, /notifyall) REQUIRE the BOT_API_KEY, sent as
//   ?key=... or header x-bot-api-key. Without it: HTTP 401, nothing forwarded.
// - The pairing page (lib/main.html) reads the key from its own page URL
//   (?key=...) and appends it to the /code request, so the OWNER opens the
//   page as https://<host>/?key=<BOT_API_KEY> and pairing works, while a
//   random visitor without the key cannot generate any code.
// - Only Node.js built-ins are used (http, no dependencies).
//
// RUN:  BOT_API_KEY=<key from .env> BOT_PORT=8000 PORT=8080 node secure-proxy.js
// The bot itself must run with BOT_PORT=8000 on localhost (default) and the
// SAME BOT_API_KEY in its environment, so its own /chreact etc. stay locked too.

import http from 'node:http';

const BOT_PORT = Number(process.env.BOT_PORT || 8000);
const LISTEN_PORT = Number(process.env.PORT || 8080);
const API_KEY = process.env.BOT_API_KEY || '';

if (!API_KEY) {
    console.error('[secure-proxy] FATAL: BOT_API_KEY is not set. Refusing to start without a key.');
    process.exit(1);
}

const SENSITIVE = new Set([
    '/code', '/list', '/status', '/connect', '/active',
    '/connect-all', '/chreact', '/vote', '/notifyall',
]);

function isSensitive(pathname) {
    if (SENSITIVE.has(pathname)) return true;
    for (const p of SENSITIVE) if (pathname.startsWith(p + '/')) return true;
    return false;
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (isSensitive(url.pathname)) {
        const key = url.searchParams.get('key') || req.headers['x-bot-api-key'] || '';
        if (key !== API_KEY) {
            res.writeHead(401, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'unauthorized' }));
            console.log(`[secure-proxy] 401 blocked ${req.method} ${url.pathname}`);
            return;
        }
    }
    // Forward everything else (including the public pairing page) to the bot.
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
    fwd.on('error', (e) => {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'bot server unreachable', detail: String(e.message) }));
    });
    req.pipe(fwd);
});

server.listen(LISTEN_PORT, () => {
    console.log(`[secure-proxy] Hammad MD secure proxy listening on :${LISTEN_PORT}, forwarding to bot on 127.0.0.1:${BOT_PORT}`);
    console.log('[secure-proxy] Sensitive endpoints (/code, /list, /status, ...) require BOT_API_KEY.');
});
