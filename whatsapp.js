// whatsapp.js - WhatsApp multi-device bot connection with Strict Privacy & Media Filters
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('node:path');
const fs = require('node:fs');
const parser = require('./parser');

let sock = null;
let currentQR = null;
let currentQRDataURL = null;
let connectionStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
let botUser = null;
const processedMessageIds = new Set();

const authDir = path.resolve(__dirname, 'auth_info_baileys');
if (!fs.existsSync(authDir)) {
  fs.mkdirSync(authDir, { recursive: true });
}

// Check if message is a bot reply or known prefix to avoid self-loop
function isBotReply(text) {
  if (!text) return true;
  const botPrefixes = ['✅', '🎉', '💰', '📚', '📅', '📊', '❌', '🗑️', '❓', '👋', '⚠️'];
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

async function startWhatsAppBot() {
  try {
    connectionStatus = 'connecting';
    console.log('[WhatsApp] Initializing connection...');

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const { version, isLatest } = await fetchLatestBaileysVersion();
    console.log(`[WhatsApp] Using WA v${version.join('.')}, isLatest: ${isLatest}`);

    sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }), // Suppress noisy protocol logs
      printQRInTerminal: false,
      auth: state,
      browser: ['Daily Expense Tracker', 'Desktop', '1.0.0']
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
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        console.log(`[WhatsApp] Connection closed. Reason code: ${statusCode}. Reconnecting: ${shouldReconnect}`);
        connectionStatus = 'disconnected';
        currentQR = null;
        currentQRDataURL = null;

        if (shouldReconnect) {
          setTimeout(startWhatsAppBot, 5000);
        } else {
          console.log('[WhatsApp] You logged out. Delete auth_info_baileys to scan new QR code.');
        }
      } else if (connection === 'open') {
        connectionStatus = 'connected';
        currentQR = null;
        currentQRDataURL = null;
        botUser = sock.user;
        console.log('\n🎉 [WhatsApp] Connected successfully as:', botUser?.id || 'Self');
        console.log('[WhatsApp] Privacy Filter: ON (Photos, videos, links, personal chats are BLOCKED).');
        console.log('[WhatsApp] Only genuine student expenses and commands will be tracked.');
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
          // Strictly ignore - never store or read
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
        // If not financial, handleMessage returns null -> IGNORE COMPLETELY!
        const reply = parser.handleMessage(text, 'WhatsApp');
        if (!reply) {
          // Message is personal chat, question, random conversation, or friend message
          // Silently do nothing. Never reply, never store in database!
          continue;
        }

        const remoteJid = msg.key.remoteJid;

        try {
          await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
          console.log(`[WhatsApp] Expense Recorded: "${text.slice(0, 40)}" -> Replied.`);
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
  getStatus
};
