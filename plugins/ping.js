// plugins/ping.js — LOCAL plugin for Hammad MD (written from scratch, 2026-12-08).
// Same loading/registration as plugins/menu.js: cmd() in ../command.js
// registers `pattern: 'ping'` (alias: 'speed'); the dispatcher calls this
// handler as handler(conn, mek, m, { from, reply, ... }).
// Latency is measured as the time to send one WhatsApp message.
import { cmd } from '../command.js';

cmd(
    {
        pattern: 'ping',
        alias: ['speed'],
        fromMe: true, // owner runs .ping in his own self-chat
        desc: 'Check bot speed / latency',
        category: 'general',
        react: '🏓',
        filename: 'ping.js',
    },
    async (conn, mek, m, ctx = {}) => {
        const from = ctx.from || mek?.key?.remoteJid;
        const reply =
            ctx.reply ||
            (async (text) => conn.sendMessage(from, { text }, { quoted: mek }));

        const start = Date.now();
        await conn.sendMessage(from, { text: '🏓 Pinging...' }, { quoted: mek });
        const latency = Date.now() - start;

        await reply(`🏓 *Pong!*\n\n⚡ Speed: ${latency} ms\n🤖 Bot: Hammad MD`);
    }
);
