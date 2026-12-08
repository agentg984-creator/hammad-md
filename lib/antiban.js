// lib/antiban.js — Anti-ban safeguards for Hammad MD (written 2026-12-08).
//
// Purpose: make the bot behave like a normal WhatsApp user so WhatsApp is
// less likely to flag the linked number — slow, human-paced sending, no
// mass messaging, no reply loops, no status/broadcast spam.
// This is NOT a ban-evasion trick and it CANNOT guarantee WhatsApp will
// never ban a number. Bans are WhatsApp's decision. The only real
// protections are: use a spare number, never spam, never mass-broadcast.
//
// How it fits the existing code (no change to the obfuscated index.js):
//  - lib/connection.js calls ensureSendGuard(conn) inside
//    addConnectionFunctions(), so every conn.sendMessage() in the bot
//    (plugins, group events, anti-delete, etc.) goes through one queue.
//  - command.js wraps every registered command handler with the same
//    guard + a per-sender cooldown, so one user cannot trigger floods.
//  - Nothing here sends to unknown numbers, and nothing auto-replies to
//    the bot itself, to other bots, or to status/broadcast messages.

import config from '../config.js';

// Limits. Defaults live here; config.js documents the same values under
// ANTI_BAN so Hammad can see/change them in one place.
const settings = {
    MIN_SEND_DELAY_MS: 1200, // minimum gap between any two outgoing messages
    COMMAND_COOLDOWN_MS: 3000, // same sender may not re-trigger a command faster
    MAX_SENDS_PER_MINUTE: 20, // hard cap on outgoing messages per rolling minute
    MAX_RECIPIENTS_PER_MINUTE: 10, // distinct chats the bot may message per minute
    MAX_TEXT_LENGTH: 4000, // outgoing text/caption is truncated at this length
    MAX_BROADCAST_RECIPIENTS: 5, // mass send above this needs owner + explicit confirm
    ...(config.ANTI_BAN || {}),
};

const OWNER_JID = '923193450969@s.whatsapp.net';

// ---------------------------------------------------------------------------
// 1. Ignore messages that must never trigger a reply (no auto-reply loops)
// ---------------------------------------------------------------------------
export function shouldIgnoreMessage(mek, m) {
    const msg = mek || m;
    if (!msg) return true;
    const key = msg.key || {};
    const remoteJid = key.remoteJid || m?.chat || '';
    // The owner's own messages in his self-chat (Message yourself) ARE
    // commands: Hammad tests the bot by writing .menu / .ping to himself.
    // Allow those — the bot must answer its owner in his own chat.
    // Any other fromMe message (the bot's own replies) is still ignored.
    const isOwnerSelfChat = key.fromMe && remoteJid === OWNER_JID;
    // The bot's own messages (except owner self-chat commands above).
    if (key.fromMe && !isOwnerSelfChat) return true;
    // Messages sent by Baileys / other bots (BAE5 / BAES ids).
    if (m?.isBot || m?.isBaileys) return true;
    if (typeof key.id === 'string' && (key.id.startsWith('BAE5') || key.id.startsWith('BAES'))) return true;
    // Status updates and broadcast lists — never auto-reply to these.
    if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@broadcast')) return true;
    // Newsletter/channel messages — never auto-reply to these.
    if (remoteJid.endsWith('@newsletter')) return true;
    return false;
}

// ---------------------------------------------------------------------------
// 2. Per-sender, per-command cooldown (one user cannot trigger floods)
// ---------------------------------------------------------------------------
const lastCommandAt = new Map(); // "sender|command" -> timestamp

export function allowCommand(senderJid, commandName) {
    if (!senderJid || !commandName) return true;
    // The owner is exempt from the cooldown (but NOT from the send queue
    // or the mass-send block below).
    if (senderJid === OWNER_JID) return true;
    const key = `${senderJid}|${String(commandName).toLowerCase()}`;
    const now = Date.now();
    const last = lastCommandAt.get(key) || 0;
    if (now - last < settings.COMMAND_COOLDOWN_MS) {
        console.log(`[AntiBan] Cooldown: ignored .${commandName} from ${senderJid}`);
        return false;
    }
    lastCommandAt.set(key, now);
    // Keep the map small.
    if (lastCommandAt.size > 1000) lastCommandAt.clear();
    return true;
}

// ---------------------------------------------------------------------------
// 3. Mass-messaging guard — refuse broadcast-style sends
// ---------------------------------------------------------------------------
// Call this BEFORE any loop that sends the same message to many chats.
// `opts.confirmed` must be an explicit, deliberate owner confirmation
// (e.g. the owner typed a confirm step) — it is never true by default.
// There is no auto-send to unknown numbers anywhere in this bot.
export function checkMassSend(recipients, opts = {}) {
    const list = Array.isArray(recipients) ? recipients : [];
    if (list.length === 0) return { allowed: false, reason: 'No recipients.' };
    if (list.length > settings.MAX_BROADCAST_RECIPIENTS) {
        return {
            allowed: false,
            reason:
                `Blocked: tried to message ${list.length} chats at once ` +
                `(limit ${settings.MAX_BROADCAST_RECIPIENTS}). Mass broadcasts get ` +
                `numbers banned. Send to a few chats at a time, or not at all.`,
        };
    }
    if (!opts.isOwner) {
        return { allowed: false, reason: 'Blocked: only the owner may send to several chats at once.' };
    }
    if (list.length > 1 && !opts.confirmed) {
        return {
            allowed: false,
            reason:
                'Blocked: sending to several chats needs an explicit owner ' +
                'confirmation first. Pass confirmed: true only after the owner confirms.',
        };
    }
    return { allowed: true, reason: '' };
}

// ---------------------------------------------------------------------------
// 4. Outgoing-message queue: delay, size cap, recipient caps, blocked JIDs
// ---------------------------------------------------------------------------
let lastSendAt = 0;
let sendChain = Promise.resolve();
const recentSends = []; // { jid, at } within the last 60 seconds

function trimText(content) {
    if (!content || typeof content !== 'object') return content;
    const out = { ...content };
    for (const field of ['text', 'caption']) {
        if (typeof out[field] === 'string' && out[field].length > settings.MAX_TEXT_LENGTH) {
            out[field] =
                out[field].slice(0, settings.MAX_TEXT_LENGTH) +
                '\n\n[Message shortened by Hammad MD anti-ban limit]';
            console.log(`[AntiBan] Truncated outgoing ${field} to ${settings.MAX_TEXT_LENGTH} chars.`);
        }
    }
    return out;
}

function isBlockedJid(jid) {
    if (!jid) return true;
    return jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter');
}

export function ensureSendGuard(conn) {
    if (!conn || conn.__antibanWrapped) return conn;
    conn.__antibanWrapped = true;
    const originalSend = conn.sendMessage.bind(conn);

    conn.sendMessage = async (jid, content, options) => {
        // Never send to status / broadcast lists / newsletter channels.
        if (isBlockedJid(jid)) {
            console.log(`[AntiBan] Blocked send to ${jid} (status/broadcast/newsletter).`);
            return null;
        }
        const task = async () => {
            const now = Date.now();
            // Rolling 60-second window: cap total sends and distinct recipients.
            while (recentSends.length && now - recentSends[0].at > 60000) recentSends.shift();
            if (recentSends.length >= settings.MAX_SENDS_PER_MINUTE) {
                console.log('[AntiBan] Blocked send: over 20 messages in one minute.');
                return null;
            }
            const distinct = new Set(recentSends.map((s) => s.jid));
            if (!distinct.has(jid) && distinct.size >= settings.MAX_RECIPIENTS_PER_MINUTE) {
                console.log(`[AntiBan] Blocked send to ${jid}: over 10 different chats in one minute.`);
                return null;
            }
            // Minimum human-paced gap between sends.
            const wait = settings.MIN_SEND_DELAY_MS - (Date.now() - lastSendAt);
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            lastSendAt = Date.now();
            recentSends.push({ jid, at: lastSendAt });
            return originalSend(jid, trimText(content), options);
        };
        // Serialise: every send waits for the previous one, so bursts
        // from different handlers cannot go out at the same instant.
        const run = sendChain.then(task);
        sendChain = run.catch(() => {});
        return run;
    };
    return conn;
}

export const ANTI_BAN_SETTINGS = settings;
