// command.js - ESM Version
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { allowCommand, ensureSendGuard, shouldIgnoreMessage } from './lib/antiban.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const commands = [];

function cmd(info, func) {
    var data = info;
    // Anti-ban: wrap every command handler so (a) the bot never replies to
    // its own / another bot's / status / broadcast messages (no reply loops),
    // (b) one sender cannot trigger the same command in a flood (cooldown),
    // and (c) every send from the handler goes through the paced send queue.
    const guardedFunc = async (conn, mek, m, ctx = {}) => {
        try { ensureSendGuard(conn); } catch (e) { /* guard is best-effort */ }
        if (shouldIgnoreMessage(mek, m)) return;
        const sender = m?.sender || mek?.key?.participant || mek?.key?.remoteJid || '';
        if (!allowCommand(sender, info.pattern || info.alias?.[0] || 'cmd')) return;
        return func(conn, mek, m, ctx);
    };
    data.function = guardedFunc;
    if (!data.dontAddCommandList) data.dontAddCommandList = false;
    if (!info.desc) info.desc = '';
    if (!data.fromMe) data.fromMe = false;
    if (!info.category) data.category = 'misc';
    if (!info.filename) data.filename = "Not Provided";
    commands.push(data);
    return data;
}

export {
    cmd,
    cmd as AddCommand,
    cmd as Function,
    cmd as Module,
    commands
};
