// config.js - ESM Version
// ---------------------------------------------------------------------------
// SAFE-USAGE WARNING — READ BEFORE LINKING ANY NUMBER (anti-ban)
// ---------------------------------------------------------------------------
// * Use a SPARE WhatsApp number for this bot, NEVER your main number.
// * Do NOT spam, do NOT mass-broadcast, do NOT message unknown numbers.
//   WhatsApp bans numbers that send many messages quickly, send the same
//   message to many people, or behave unlike a normal user.
// * Keep usage normal and human-paced: a few chats, real conversations,
//   no bulk sending. The safeguards in lib/antiban.js (send queue with a
//   minimum delay, per-command cooldown, message-size cap, mass-send
//   block, no replies to status/broadcast/bot messages) only LOWER the
//   risk — they CANNOT guarantee WhatsApp will never ban a number.
//   A ban is WhatsApp's decision, and no bot can promise "no ban".
// * Do NOT expose this server publicly: the /code pairing endpoint has no
//   authentication, so anyone who can reach the server could generate a
//   pairing code for any number. Run it on localhost / behind a firewall.
// ---------------------------------------------------------------------------
import dotenv from 'dotenv';
dotenv.config();

const config = {
    // Anti-ban limits (used by lib/antiban.js; see that file for details).
    // MIN_SEND_DELAY_MS: minimum gap between any two outgoing messages.
    // COMMAND_COOLDOWN_MS: same sender may not re-trigger a command faster.
    // MAX_SENDS_PER_MINUTE / MAX_RECIPIENTS_PER_MINUTE: hard caps per minute.
    // MAX_TEXT_LENGTH: outgoing text/caption is truncated at this length.
    // MAX_BROADCAST_RECIPIENTS: mass send above this is refused outright.
    ANTI_BAN: {
        MIN_SEND_DELAY_MS: 1200,
        COMMAND_COOLDOWN_MS: 3000,
        MAX_SENDS_PER_MINUTE: 20,
        MAX_RECIPIENTS_PER_MINUTE: 10,
        MAX_TEXT_LENGTH: 4000,
        MAX_BROADCAST_RECIPIENTS: 5,
    },

    // MongoDB Configuration (only from environment - NO hardcoded URL)
    MONGODB_URL: process.env.MONGODB_URL,
    
    // Fixed Database Name
    DB_NAME: process.env.DB_NAME || 'hammadmd',
    
    // Collections Configuration
    COLLECTIONS: {
        SESSIONS: 'whatsapp_sessions',
        NUMBERS: 'active_numbers',
        CONFIGS: 'bot_configs'
    },
    
    // Bot Configuration
    AUTO_VIEW_STATUS: 'true',
    ANTI_STATUS: 'false',
    AUTO_LIKE_STATUS: 'false',
    MENTION_REPLY: 'false',
    AUTO_RECORDING: 'false',
    AUTO_REACT: 'false',
    AUTO_TYPING: 'false',
    ALWAYS_ONLINE: 'false',
    VERSION: '3.0.0 Bᴇᴛᴀ',
    DESCRIPTION: '*© ᴘᴏᴡᴇʀᴇᴅ ʙʏ Hammad MD*',
    ANTI_DELETE_PATH: 'inbox',
    ANTI_DELETE: 'false',
    ANTI_EDIT_PATH: 'inbox',
    ANTI_EDIT: 'false',
    STICKER_NAME: 'Hammad MD',
    ANTI_LINK: 'true',
    WELCOME: 'false',
    GOODBYE: 'false',
    WELCOME_MESSAGE: '*_✨ Welcome @user! 🌸 Glad to have you here in this group. Enjoy your stay! 🫶_*',
    GOODBYE_MESSAGE: '*_👋 Goodbye @user! 🌙 We will miss you, take care! 💫_*',
    ADMIN_ACTION: 'false',
    MODE: 'public',
    PREFIX: '.',
    ANTI_CALL: 'false',
    REJECT_MSG: '*Call Rejected Automatically 📵*',
    READ_MESSAGE: 'false',
    AUTO_STATUS_SEEN: 'true',
    OWNER_REACT: 'false',
    AUTO_LIKE_EMOJI: ['❤️', '🔥', '👑', '🖤', '😍', '💎'],
    REACT_EMOJIS: ['🌈', '🕊️', '🌚', '🦢', '🎀', '💗', '🌺', '🌝', '🦋', '💐', '👀', '🍂', '🫶', '🤌', '💕', '🫠', '🫀', '🫰', '🪽', '🪐', '🍓', '💍', '🌷'],
    STATUS_REACT_EMOJIS: ['💗', '🎀', '🫶🏻', '🌚', '💐', '🦋'],
    
    // Bot Identity
    BOT_NAME: 'Hammad MD',
    OWNER_NAME: 'Hammad MD',
    OWNER_NUMBER: '923193450969', 
    DEV: '923193450969',           
    IK_IMAGE_PATH: './lib/queenmd.jpg',
    BOT_IMAGE: 'https://pomf2.lain.la/f/f4fwx6ge.jpg',
    CONNECT_MSG_IMAGE: 'https://pomf2.lain.la/f/f4fwx6ge.jpg',
    NEWSLETTER_NAME: 'Hammad MD',
      
    // System Configuration
    MAX_RETRIES: 3,
    OTP_EXPIRY: 300000,
    SUDO: [
        "923193450969@s.whatsapp.net",
    ],
    
    // Default Settings Template
    DEFAULT_SETTINGS: {
        AUTO_VIEW_STATUS: 'true',
        ANTI_STATUS: 'false',
        AUTO_LIKE_STATUS: 'false',
        MENTION_REPLY: 'false',
        AUTO_STATUS_SEEN: 'true',
        READ_MESSAGE: 'false',
        
        AUTO_RECORDING: 'false',
        AUTO_REACT: 'false',
        AUTO_TYPING: 'false',
        ALWAYS_ONLINE: 'false',
        OWNER_REACT: 'false',
        
        ANTI_DELETE: 'false',
        ANTI_DELETE_PATH: 'inbox',
        ANTI_CALL: 'false',
        ANTI_LINK: 'true',
        
        WELCOME: 'false',
        GOODBYE: 'false',
        ADMIN_ACTION: 'false',
        
        WELCOME_MESSAGE: '*_✨ Welcome @user! 🌸 Glad to have you here in this group. Enjoy your stay! 🫶_*',
        GOODBYE_MESSAGE: '*_👋 Goodbye @user! 🌙 We will miss you, take care! 💫_*',
        REJECT_MSG: '*Call Rejected Automatically 📵*',
        
        VERSION: '7.0.0 Bᴇᴛᴀ',
        OWNER_NAME: 'Hammad MD',
        OWNER_NUMBER: '923193450969',
        DEV: '923193450969',          
        DESCRIPTION: '*© ᴘᴏᴡᴇʀᴇᴅ ʙʏ Hammad MD*',
        STICKER_NAME: 'Hammad MD',
        MODE: 'public',
        PREFIX: '.',
        BOT_NAME: 'Hammad MD',
        BOT_IMAGE: 'https://pomf2.lain.la/f/f4fwx6ge.jpg',
        CONNECT_MSG_IMAGE: 'https://pomf2.lain.la/f/f4fwx6ge.jpg',
            NEWSLETTER_NAME: 'Hammad MD',
        AUTO_LIKE_EMOJI: ['❤️', '🔥', '👑', '🖤', '😍', '💎'],
        REACT_EMOJIS: ['🌈', '🕊️', '🌚', '🦢', '🎀', '💗', '🌺', '🌝', '🦋', '💐', '👀', '🍂', '🫶', '🤌', '💕', '🫠', '🫀', '🫰', '🪽', '🪐', '🍓', '💍', '🌷'],
        STATUS_REACT_EMOJIS: ['💗', '🎀', '🫶🏻', '🌚', '💐', '🦋'],
      
        SUDO: [
            "923193450969@s.whatsapp.net",
        ]
    }
};

export default config;
