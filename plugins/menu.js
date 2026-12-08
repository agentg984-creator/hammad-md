// plugins/menu.js — LOCAL plugin for Hammad MD (written from scratch, 2026-12-08).
// How it loads: index.js (wdUo) imports every .js file in plugins/ on startup.
// Importing this file calls cmd() in ../command.js, which registers the command.
// The dispatcher matches the first word after the prefix (config PREFIX '.')
// against `pattern` (or `alias`) and calls the handler as:
//   handler(conn, mek, m, { from, reply, pushname, ... })
// where conn = Baileys socket, mek = raw message, m = processed message,
// and the 4th arg is the context object built in index.js.
import { cmd, commands } from '../command.js';
import config from '../config.js';

cmd(
    {
        pattern: 'menu',
        alias: ['help', 'list'],
        fromMe: true, // owner runs .menu in his own self-chat
        desc: 'Show the Hammad MD command menu',
        category: 'general',
        react: '📜',
        filename: 'menu.js',
    },
    async (conn, mek, m, ctx = {}) => {
        const from = ctx.from || mek?.key?.remoteJid;
        const reply =
            ctx.reply ||
            (async (text) => conn.sendMessage(from, { text }, { quoted: mek }));
        const name = ctx.pushname || 'User';

        // List every registered command (this plugin + any others in plugins/).
        const list = commands
            .filter((c) => !c.dontAddCommandList && c.pattern)
            .map((c) => `• .${c.pattern} — ${c.desc || 'No description'}`)
            .join('\n');

        const text =
            `╭─「 *🤖 ${config.BOT_NAME || 'Hammad MD'}* 」\n` +
            `│ 👋 Hello, ${name}\n` +
            `│ 👑 Owner: ${config.OWNER_NAME || 'Hammad MD'}\n` +
            `│ 🔖 Prefix: ${config.PREFIX || '.'}\n` +
            `╰─────────────────\n\n` +
            `*📜 Commands:*\n${list || '• .menu — Show the Hammad MD command menu'}\n\n` +
            `${config.DESCRIPTION || '*© ᴘᴏᴡᴇʀᴇᴅ ʙʏ Hammad MD*'}`;

        // Menu picture: BOT_IMAGE from config.js (Hammad's own hosted picture).
        // If the image cannot be sent, fall back to a plain text menu.
        try {
            await conn.sendMessage(
                from,
                { image: { url: config.BOT_IMAGE }, caption: text },
                { quoted: mek }
            );
        } catch (e) {
            await reply(text);
        }
    }
);
