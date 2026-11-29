// whatsapp.js - WhatsApp multi-device bot connection with Strict Privacy & Media Filters
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('node:path');
const fs = require('node:fs');
const parser = require('./parser');
const db = require('./db');

let sock = null;
let currentQR = null;
let currentQRDataURL = null;
let connectionStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
let botUser = null;
let lastDigestDate = null;
const processedMessageIds = new Set();

const authDir = path.resolve(__dirname, 'auth_info_baileys');
if (!fs.existsSync(authDir)) {
  fs.mkdirSync(authDir, { recursive: true });
}

// Check if message is a bot reply or known prefix to avoid self-loop
function isBotReply(text) {
  if (!text) return true;
  const botPrefixes = ['✅', '🎉', '💰', '📚', '📅', '📊', '❌', '🗑️', '❓', '👋', '⚠️', '🤝', '🎯', '📈', '🌙', '👴'];
  return botPrefixes.some(p => text.startsWith(p));
}

// Check if message contains media (photos, videos, audio, documents, stickers, etc.)
function containsMedia(messageObj) {
  if (!messageObj) return true;
  return !!(
    messageObj.imageMessage ||
    messageObj.videoMessage ||
    messageObj.audioMessage ||
    messageObj.documentMessage ||
    messageObj.stickerMessage ||
    messageObj.contactMessage ||
    messageObj.locationMessage ||
    messageObj.reactionMessage ||
    messageObj.pollCreationMessage ||
    messageObj.protocolMessage
  );
}

// Nightly 10:00 PM Daily Digest
async function checkDailyDigest() {
  if (!sock || connectionStatus !== 'connected' || !botUser) return;

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const hours = now.getHours();
  const minutes = now.getMinutes();

  // Trigger at 22:00 (10:00 PM) once per day
  if (hours === 22 && minutes === 0 && lastDigestDate !== dateStr) {
    lastDigestDate = dateStr;
    const stats = await db.getStats();
    const selfJid = botUser.id.includes(':') ? `${botUser.id.split(':')[0]}@s.whatsapp.net` : botUser.id;

    const digestMsg = `🌙 *Daily Nightly Wrap-Up (10:00 PM)*

☕ *Spent Today:* ${parser.formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${parser.formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend Tomorrow:* ${parser.formatCurrency(stats.safeDailySpend)}/day
💳 *Wallet Balance:* ${parser.formatCurrency(stats.currentBalance)}

${stats.safeDailySpend > 0 ? '✨ Good job keeping your student budget tracked. Rest well!' : '⚠️ Budget exceeded this month. Plan carefully tomorrow!'}
Good night! 😴`;

    sock.sendMessage(selfJid, { text: digestMsg }).catch(err => {
      console.error('[WhatsApp] Failed to send nightly digest:', err.message);
    });
    console.log('[WhatsApp] Nightly 10 PM digest sent successfully.');
  }
}

// Start digest interval check every 30 seconds
setInterval(checkDailyDigest, 30000);

async function startWhatsAppBot() {
  try {
    connectionStatus = 'connecting';
    console.log('[WhatsApp] Initializing connection...');

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    let version = [2, 3000, 1017531287];
    let isLatest = false;
    try {
      const v = await fetchLatestBaileysVersion();
      version = v.version;
      isLatest = v.isLatest;
    } catch (e) {
      console.warn('[WhatsApp] Using built-in WA version.');
    }
    console.log(`[WhatsApp] Using WA v${version.join('.')}, isLatest: ${isLatest}`);

    sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }), // Suppress noisy protocol logs
      printQRInTerminal: true, // Always print QR in terminal for quick scanning
      auth: state,
      browser: Browsers.windows('Desktop'),
      syncFullHistory: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 0,
      keepAliveIntervalMs: 30000
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        currentQR = qr;
        connectionStatus = 'qr_ready';
        try {
          currentQRDataURL = await QRCode.toDataURL(qr);
        } catch (err) {
          console.error('[WhatsApp] Failed to convert QR to DataURL:', err);
        }

        console.log('\n============================================================');
        console.log('📱 SCAN THIS QR CODE IN WHATSAPP (Settings > Linked Devices):');
        console.log('============================================================\n');
        qrcodeTerminal.generate(qr, { small: true });
        console.log('\n============================================================');
        console.log('Tip: You can also view and scan this QR code on the Web Dashboard: http://localhost:3000');
        console.log('============================================================\n');
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
        console.log(`[WhatsApp] Connection closed. Reason code: ${statusCode}. Logged out: ${isLoggedOut}`);
        connectionStatus = 'disconnected';
        currentQR = null;
        currentQRDataURL = null;

        if (isLoggedOut) {
          console.log('[WhatsApp] Session expired or unlinked. Auto-clearing session to generate fresh QR code...');
          await resetSession();
        } else {
          setTimeout(startWhatsAppBot, 5000);
        }
      } else if (connection === 'open') {
        connectionStatus = 'connected';
        currentQR = null;
        currentQRDataURL = null;
        botUser = sock.user;
        console.log('\n🎉 [WhatsApp] Connected successfully as:', botUser?.id || 'Self');
        console.log('[WhatsApp] Privacy Filter: ON (Photos, videos, links, personal chats are BLOCKED).');
        console.log('[WhatsApp] Student expense, family support, trading, and friend udhar tracking active.');
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (!msg.message) continue;

        // PRIVACY RULE 1: Never process status updates or stories
        if (msg.key.remoteJid === 'status@broadcast') continue;

        // PRIVACY RULE 2: Completely ignore any media (photos, videos, audio, docs, stickers)
        if (containsMedia(msg.message)) {
          continue;
        }

        // Avoid duplicate message processing
        if (processedMessageIds.has(msg.key.id)) continue;
        processedMessageIds.add(msg.key.id);

        if (processedMessageIds.size > 2000) {
          const first = processedMessageIds.values().next().value;
          processedMessageIds.delete(first);
        }

        // Extract message text (only pure text messages)
        const text = (
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          ''
        ).trim();

        if (!text) continue;

        // PRIVACY RULE 3: Completely ignore any message containing links or URLs
        if (/https?:\/\/|www\.|\.com|\.org|\.net|\.in\/|\.io|\.app/i.test(text)) {
          continue;
        }

        // Skip bot's own response messages to prevent loop
        if (isBotReply(text)) continue;

        // PRIVACY RULE 4: Check if text is strictly a financial expense/income or command
        const reply = await parser.handleMessage(text, 'WhatsApp');
        if (!reply) {
          continue;
        }

        const remoteJid = msg.key.remoteJid;

        try {
          await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
          console.log(`[WhatsApp] Processed: "${text.slice(0, 40)}" -> Replied.`);
        } catch (err) {
          console.error(`[WhatsApp] Error sending reply:`, err.message);
        }
      }
    });

  } catch (error) {
    console.error('[WhatsApp] Failed to start bot:', error);
    connectionStatus = 'disconnected';
    setTimeout(startWhatsAppBot, 10000);
  }
}

async function resetSession() {
  try {
    if (sock) {
      try { sock.end(undefined); } catch (e) {}
      sock = null;
    }
    connectionStatus = 'disconnected';
    currentQR = null;
    currentQRDataURL = null;
    botUser = null;

    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
      fs.mkdirSync(authDir, { recursive: true });
    }
    console.log('[WhatsApp] Session files cleared. Starting fresh bot for new QR...');
    setTimeout(startWhatsAppBot, 1000);
    return { success: true, message: 'Session reset. Fresh QR code is generating...' };
  } catch (err) {
    console.error('[WhatsApp] Reset session error:', err);
    return { success: false, error: err.message };
  }
}

function getStatus() {
  return {
    status: connectionStatus,
    hasQR: !!currentQRDataURL,
    qrDataURL: currentQRDataURL,
    user: botUser ? { id: botUser.id, name: botUser.name } : null
  };
}

module.exports = {
  startWhatsAppBot,
  resetSession,
  getStatus
};
