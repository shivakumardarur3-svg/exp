// whatsapp.js - Multi-Session / Multi-QR WhatsApp Manager for Family & Student Tracking
// Allows each family member (Shiva, Father, etc.) to have their own QR code and WhatsApp session
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('node:path');
const fs = require('node:fs');
const parser = require('./parser');
const db = require('./db');

// Multi-session storage
const sessions = new Map();
const processedMessageIds = new Set();
let lastDigestDate = null;

// Default session definitions
const DEFAULT_SESSIONS = [
  { id: 'shiva', name: 'Shiva', role: 'Student', dir: 'auth_info_baileys', autoStart: true },
  { id: 'father', name: 'Father / Daddy', role: 'Father', dir: 'auth_info_baileys_father', autoStart: false }
];

function getAuthDir(dirName) {
  const p = path.resolve(__dirname, dirName);
  if (!fs.existsSync(p)) {
    fs.mkdirSync(p, { recursive: true });
  }
  return p;
}

function isBotReply(text) {
  if (!text) return true;
  const botPrefixes = ['✅', '🎉', '💰', '📚', '📅', '📊', '❌', '🗑️', '❓', '👋', '⚠️', '🤝', '🎯', '📈', '🌙', '👴', '🌾', '👨‍👦'];
  return botPrefixes.some(p => text.startsWith(p));
}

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

// Nightly 10 PM wrap-up to all connected sessions
async function checkDailyDigest() {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const hours = now.getHours();
  const minutes = now.getMinutes();

  if (hours === 22 && minutes === 0 && lastDigestDate !== dateStr) {
    lastDigestDate = dateStr;
    const stats = await db.getStats();

    for (const [id, sess] of sessions.entries()) {
      if (sess.sock && sess.connectionStatus === 'connected' && sess.botUser) {
        const selfJid = sess.botUser.id.includes(':') ? `${sess.botUser.id.split(':')[0]}@s.whatsapp.net` : sess.botUser.id;
        
        let digestMsg;
        if (sess.role === 'Father') {
          digestMsg = `🌙 *Agriculture & Family Nightly Wrap-Up (10:00 PM)*
🌾 *Agriculture Expense Today:* ${parser.formatCurrency(stats.familySummary.agriExpenseTotal)}
🏥 *Health & Medical Expense:* ${parser.formatCurrency(stats.familySummary.healthExpenseTotal)}
💳 *Family Wallet Balance:* ${parser.formatCurrency(stats.currentBalance)}
Good night Appaji! 😴`;
        } else {
          digestMsg = `🌙 *Student Daily Nightly Wrap-Up (10:00 PM)*
☕ *Spent Today:* ${parser.formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${parser.formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend Tomorrow:* ${parser.formatCurrency(stats.safeDailySpend)}/day
💳 *Wallet Balance:* ${parser.formatCurrency(stats.currentBalance)}
${stats.safeDailySpend > 0 ? '✨ Good job keeping your student budget tracked. Rest well!' : '⚠️ Budget exceeded this month. Plan carefully tomorrow!'}
Good night! 😴`;
        }

        sess.sock.sendMessage(selfJid, { text: digestMsg }).catch(err => {
          console.error(`[WhatsApp ${sess.name}] Failed to send nightly digest:`, err.message);
        });
      }
    }
    console.log('[WhatsApp] Nightly 10 PM digest executed.');
  }
}

setInterval(checkDailyDigest, 30000);

/**
 * Start a specific WhatsApp Session
 */
async function startSession(sessionId = 'shiva', customMeta = {}) {
  let sess = sessions.get(sessionId);
  if (!sess) {
    const defaultDef = DEFAULT_SESSIONS.find(s => s.id === sessionId) || {
      id: sessionId,
      name: customMeta.name || sessionId,
      role: customMeta.role || 'Member',
      dir: `auth_info_baileys_${sessionId}`
    };

    sess = {
      id: sessionId,
      name: defaultDef.name,
      role: defaultDef.role,
      dir: defaultDef.dir,
      sock: null,
      connectionStatus: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
      currentQR: null,
      currentQRDataURL: null,
      botUser: null,
      restartTimeout: null
    };
    sessions.set(sessionId, sess);
  }

  // Already connected or connecting
  if (sess.connectionStatus === 'connected' && sess.sock) {
    return { success: true, message: `Session ${sess.name} is already connected.` };
  }

  try {
    sess.connectionStatus = 'connecting';
    const authDir = getAuthDir(sess.dir);
    console.log(`[WhatsApp ${sess.name}] Initializing session from ${sess.dir}...`);

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    let version = [2, 3000, 1017531287];
    let isLatest = false;
    try {
      const v = await fetchLatestBaileysVersion();
      version = v.version;
      isLatest = v.isLatest;
    } catch (e) {
      // fallback
    }

    const sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false, // We print custom formatted terminal QR below
      auth: state,
      browser: Browsers.windows(`Desktop (${sess.name})`),
      syncFullHistory: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 0,
      keepAliveIntervalMs: 30000
    });

    sess.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        sess.currentQR = qr;
        sess.connectionStatus = 'qr_ready';
        try {
          sess.currentQRDataURL = await QRCode.toDataURL(qr);
        } catch (err) {
          console.error(`[WhatsApp ${sess.name}] QR generation error:`, err);
        }

        console.log(`\n============================================================`);
        console.log(`📱 SCAN QR CODE FOR: [ ${sess.name} (${sess.role}) ]`);
        console.log(`============================================================\n`);
        qrcodeTerminal.generate(qr, { small: true });
        console.log(`\n💡 Scan in WhatsApp > Linked Devices for ${sess.name}`);
        console.log(`Web Dashboard: http://localhost:3000 (Family QR Tab)\n`);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
        console.log(`[WhatsApp ${sess.name}] Connection closed. Code: ${statusCode}. Logged out: ${isLoggedOut}`);
        sess.connectionStatus = 'disconnected';
        sess.currentQR = null;
        sess.currentQRDataURL = null;

        if (isLoggedOut) {
          console.log(`[WhatsApp ${sess.name}] Session unlinked. Clearing auth folder to generate fresh QR...`);
          await resetSession(sessionId);
        } else {
          if (sess.restartTimeout) clearTimeout(sess.restartTimeout);
          sess.restartTimeout = setTimeout(() => startSession(sessionId), 6000);
        }
      } else if (connection === 'open') {
        sess.connectionStatus = 'connected';
        sess.currentQR = null;
        sess.currentQRDataURL = null;
        sess.botUser = sock.user;

        const phoneDigits = sess.botUser?.id ? sess.botUser.id.split(':')[0].replace(/[^0-9]/g, '') : '';
        console.log(`\n🎉 [WhatsApp ${sess.name}] Connected successfully!`);
        console.log(`   User Phone: ${phoneDigits || 'Self'}`);
        console.log(`   Role: ${sess.role}`);
        console.log(`   Session: ${sessionId}`);

        // Update phone in family_members table
        if (phoneDigits) {
          db.upsertFamilyMember({
            member_id: sess.id,
            name: sess.name,
            phone: phoneDigits,
            role: sess.role,
            notes: `Auto-paired via WhatsApp Session ${sess.id}`
          }).catch(() => {});
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (!msg.message) continue;
        if (msg.key.remoteJid === 'status@broadcast') continue;
        if (containsMedia(msg.message)) continue;

        if (processedMessageIds.has(msg.key.id)) continue;
        processedMessageIds.add(msg.key.id);
        if (processedMessageIds.size > 3000) {
          const first = processedMessageIds.values().next().value;
          processedMessageIds.delete(first);
        }

        const text = (
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          ''
        ).trim();

        if (!text) continue;
        if (/https?:\/\/|www\.|\.com|\.org|\.net|\.in\/|\.io|\.app/i.test(text)) continue;
        if (isBotReply(text)) continue;

        // Detect who sent this message
        let senderPhone = '';
        let senderName = sess.name;
        let senderRole = sess.role;

        if (msg.key.fromMe) {
          // Message sent by the paired session account (e.g. self-chat or outbound)
          senderPhone = sess.botUser?.id ? sess.botUser.id.split(':')[0].replace(/[^0-9]/g, '') : '';
          senderName = sess.name;
          senderRole = sess.role;
        } else {
          // Incoming message from a contact / family member
          const rawJid = msg.key.participant || msg.key.remoteJid || '';
          senderPhone = rawJid.split('@')[0].replace(/[^0-9]/g, '');

          // Check if senderPhone matches any registered family member
          const matchedMember = await db.getMemberByPhone(senderPhone);
          if (matchedMember) {
            senderName = matchedMember.name;
            senderRole = matchedMember.role;
          } else {
            senderName = msg.pushName || `User (+${senderPhone.slice(-4)})`;
            senderRole = 'Family Member';
          }
        }

        // Pass to Parser with full member metadata
        const reply = await parser.handleMessage(text, 'WhatsApp', {
          sessionId,
          memberName: senderName,
          memberPhone: senderPhone,
          memberRole: senderRole
        });

        if (!reply) continue;

        const remoteJid = msg.key.remoteJid;
        try {
          await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
          console.log(`[WhatsApp ${sess.name}] Replied to ${senderName} (${text.slice(0, 35)}...)`);
        } catch (err) {
          console.error(`[WhatsApp ${sess.name}] Error sending reply:`, err.message);
        }
      }
    });

    return { success: true, message: `Session ${sess.name} initiated.` };
  } catch (err) {
    console.error(`[WhatsApp ${sess.name}] Failed to start:`, err);
    sess.connectionStatus = 'disconnected';
    setTimeout(() => startSession(sessionId), 10000);
    return { success: false, error: err.message };
  }
}

/**
 * Reset a specific WhatsApp session (clears auth files to generate fresh QR)
 */
async function resetSession(sessionId = 'shiva') {
  const sess = sessions.get(sessionId) || DEFAULT_SESSIONS.find(s => s.id === sessionId);
  if (!sess) return { success: false, error: 'Session not found' };

  try {
    if (sess.sock) {
      try { sess.sock.end(undefined); } catch (e) {}
      sess.sock = null;
    }
    sess.connectionStatus = 'disconnected';
    sess.currentQR = null;
    sess.currentQRDataURL = null;
    sess.botUser = null;

    const authDir = getAuthDir(sess.dir || `auth_info_baileys_${sessionId}`);
    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
      fs.mkdirSync(authDir, { recursive: true });
    }
    console.log(`[WhatsApp ${sess.name || sessionId}] Auth folder cleared. Generating fresh QR...`);
    setTimeout(() => startSession(sessionId), 1500);
    return { success: true, message: `Session ${sess.name || sessionId} reset. Generating fresh QR code...` };
  } catch (err) {
    console.error(`[WhatsApp ${sessionId}] Reset session error:`, err);
    return { success: false, error: err.message };
  }
}

/**
 * Get status of all active and configured sessions
 */
function getAllSessionsStatus() {
  const result = [];
  
  // Ensure default sessions are listed even if not started yet
  for (const def of DEFAULT_SESSIONS) {
    const s = sessions.get(def.id);
    if (s) {
      result.push({
        id: s.id,
        name: s.name,
        role: s.role,
        status: s.connectionStatus,
        hasQR: !!s.currentQRDataURL,
        qrDataURL: s.currentQRDataURL,
        user: s.botUser ? { id: s.botUser.id, name: s.botUser.name } : null
      });
    } else {
      result.push({
        id: def.id,
        name: def.name,
        role: def.role,
        status: 'disconnected',
        hasQR: false,
        qrDataURL: null,
        user: null
      });
    }
  }

  // Any custom dynamically added sessions
  for (const [id, s] of sessions.entries()) {
    if (!DEFAULT_SESSIONS.some(d => d.id === id)) {
      result.push({
        id: s.id,
        name: s.name,
        role: s.role,
        status: s.connectionStatus,
        hasQR: !!s.currentQRDataURL,
        qrDataURL: s.currentQRDataURL,
        user: s.botUser ? { id: s.botUser.id, name: s.botUser.name } : null
      });
    }
  }

  return result;
}

/**
 * Legacy backwards compatibility helpers
 */
async function startWhatsAppBot() {
  // Start primary session (Shiva)
  await startSession('shiva');
}

function getStatus(sessionId = 'shiva') {
  const s = sessions.get(sessionId);
  if (!s) {
    return {
      status: 'disconnected',
      hasQR: false,
      qrDataURL: null,
      user: null,
      sessions: getAllSessionsStatus()
    };
  }
  return {
    status: s.connectionStatus,
    hasQR: !!s.currentQRDataURL,
    qrDataURL: s.currentQRDataURL,
    user: s.botUser ? { id: s.botUser.id, name: s.botUser.name } : null,
    sessionId: s.id,
    sessionName: s.name,
    sessions: getAllSessionsStatus()
  };
}

module.exports = {
  startSession,
  resetSession,
  getAllSessionsStatus,
  startWhatsAppBot,
  getStatus
};
