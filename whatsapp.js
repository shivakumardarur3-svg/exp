// whatsapp.js - Concurrent Multi-Device WhatsApp Manager for Joint Family
// Allows Dad, Uncle, Shiva, Brother, Sister, and Mother to connect at the same time on ONE server
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('node:path');
const fs = require('node:fs');
const parser = require('./parser');
const db = require('./db');
const config = require('./config');

// Active sessions map: sessionId -> session object
const sessions = new Map();
const processedMessageIds = new Set();
let lastDigestDate = null;

function getAuthDir(dirName) {
  const p = path.resolve(__dirname, dirName);
  if (!fs.existsSync(p)) {
    fs.mkdirSync(p, { recursive: true });
  }
  return p;
}

function isBotReply(text) {
  if (!text) return true;
  const botPrefixes = ['✅', '🎉', '💰', '📚', '📅', '📊', '❌', '🗑️', '❓', '👋', '⚠️', '🤝', '🎯', '📈', '🌙', '👴', '🌾', '👨‍👦', '📖', '🎓'];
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

// Nightly 10 PM wrap-up to all connected family members
async function checkDailyDigest() {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const hours = now.getHours();
  const minutes = now.getMinutes();

  if (hours === 22 && minutes === 0 && lastDigestDate !== dateStr) {
    lastDigestDate = dateStr;
    const stats = await db.getStats();
    const fam = stats.familySummary;

    for (const [id, sess] of sessions.entries()) {
      if (sess.sock && sess.connectionStatus === 'connected' && sess.botUser) {
        const selfJid = sess.botUser.id.includes(':') ? `${sess.botUser.id.split(':')[0]}@s.whatsapp.net` : sess.botUser.id;
        
        let digestMsg;
        if (sess.role.includes('Father') || sess.role.includes('Uncle')) {
          digestMsg = `🌙 *Joint Family & Agriculture Daily Wrap-Up (10:00 PM)*
🌾 *Agriculture Expense Today:* ${parser.formatCurrency(fam.agriExpenseTotal)}
💰 *Crop & Mandi Receipts:* ${parser.formatCurrency(fam.agriIncomeTotal)}
🏥 *Health & Medical Expense:* ${parser.formatCurrency(fam.healthExpenseTotal)}
💳 *Joint Family Balance:* ${parser.formatCurrency(stats.currentBalance)}
Good night! Rest well! 😴`;
        } else if (sess.role.includes('Student')) {
          const studentData = fam.studentsSummary?.find(s => s.name.toLowerCase().includes(sess.id.toLowerCase())) || {};
          digestMsg = `🌙 *Student Daily Wrap-Up (10:00 PM) - ${sess.name}*
📚 *Education Spent Today:* ${parser.formatCurrency(studentData.educationSpent || 0)}
💵 *Cash in Hand Remaining:* ${parser.formatCurrency(studentData.cashInHand || 0)}
🎯 *Safe Daily Spend:* ${parser.formatCurrency(stats.safeDailySpend)}/day
Rest well and keep up the great studies! 😴`;
        } else {
          digestMsg = `🌙 *Family Nightly Wrap-Up (10:00 PM)*
💳 *Family Balance:* ${parser.formatCurrency(stats.currentBalance)}
Good night! 😴`;
        }

        sess.sock.sendMessage(selfJid, { text: digestMsg }).catch(err => {
          console.error(`[WhatsApp ${sess.name}] Failed to send nightly digest:`, err.message);
        });
      }
    }
    console.log('[WhatsApp] Nightly 10 PM multi-member digest executed.');
  }
}

setInterval(checkDailyDigest, 30000);

/**
 * Start a specific WhatsApp Session for a family member
 */
async function startSession(sessionId) {
  const memberDef = config.FAMILY_MEMBERS.find(m => m.id === sessionId) || {
    id: sessionId,
    name: sessionId,
    role: 'Member',
    dir: `auth_info_baileys_${sessionId}`
  };

  let sess = sessions.get(sessionId);
  if (!sess) {
    sess = {
      id: sessionId,
      name: memberDef.name,
      role: memberDef.role,
      dir: memberDef.dir,
      sock: null,
      connectionStatus: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
      currentQR: null,
      currentQRDataURL: null,
      botUser: null,
      restartTimeout: null
    };
    sessions.set(sessionId, sess);
  }

  // If already connected
  if (sess.connectionStatus === 'connected' && sess.sock) {
    return { success: true, message: `Session for ${sess.name} is already connected.` };
  }

  try {
    sess.connectionStatus = 'connecting';
    const authDir = getAuthDir(sess.dir);

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    let version = [2, 3000, 1017531287];
    let isLatest = false;
    try {
      const v = await fetchLatestBaileysVersion();
      version = v.version;
      isLatest = v.isLatest;
    } catch (e) {}

    const sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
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

        console.log(`\n📱 [WhatsApp] QR Ready for: [ ${sess.name} (${sess.role}) ]`);
        console.log(`   Scan at http://localhost:${config.PORT} (Family WhatsApp QR Tab)\n`);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
        sess.connectionStatus = 'disconnected';
        sess.currentQR = null;
        sess.currentQRDataURL = null;

        console.log(`[WhatsApp ${sess.name}] Connection closed (Code: ${statusCode}). Logged out: ${isLoggedOut}`);

        if (isLoggedOut) {
          console.log(`[WhatsApp ${sess.name}] Session unlinked. Clearing auth to generate fresh QR...`);
          await resetSession(sessionId);
        } else {
          if (sess.restartTimeout) clearTimeout(sess.restartTimeout);
          sess.restartTimeout = setTimeout(() => startSession(sessionId), 7000);
        }
      } else if (connection === 'open') {
        sess.connectionStatus = 'connected';
        sess.currentQR = null;
        sess.currentQRDataURL = null;
        sess.botUser = sock.user;

        const phoneDigits = sess.botUser?.id ? sess.botUser.id.split(':')[0].replace(/[^0-9]/g, '') : '';
        console.log(`\n🎉 [WhatsApp Connected] ${sess.name} (${sess.role}) is LIVE!`);
        console.log(`   Phone Number: +${phoneDigits || 'Self'}`);
        console.log(`   Session Dir: ${sess.dir}\n`);

        if (phoneDigits) {
          db.upsertFamilyMember({
            member_id: sess.id,
            name: sess.name,
            phone: phoneDigits,
            role: sess.role,
            notes: `Auto-paired via Session ${sess.id}`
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
        if (processedMessageIds.size > 4000) {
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
          // Sent from the connected account itself
          senderPhone = sess.botUser?.id ? sess.botUser.id.split(':')[0].replace(/[^0-9]/g, '') : '';
          senderName = sess.name;
          senderRole = sess.role;
        } else {
          // Incoming message from a family contact / group
          const rawJid = msg.key.participant || msg.key.remoteJid || '';
          senderPhone = rawJid.split('@')[0].replace(/[^0-9]/g, '');

          const matchedMember = await db.getMemberByPhone(senderPhone);
          if (matchedMember) {
            senderName = matchedMember.name;
            senderRole = matchedMember.role;
          } else {
            senderName = msg.pushName || `User (+${senderPhone.slice(-4)})`;
            senderRole = 'Family Member';
          }
        }

        // Pass to Parser with member metadata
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
          console.log(`[WhatsApp ${sess.name}] Handled: "${text.slice(0, 30)}..." for ${senderName}`);
        } catch (err) {
          console.error(`[WhatsApp ${sess.name}] Reply error:`, err.message);
        }
      }
    });

    return { success: true, message: `Session for ${sess.name} initiated.` };
  } catch (err) {
    console.error(`[WhatsApp ${sess.name}] Start error:`, err);
    sess.connectionStatus = 'disconnected';
    setTimeout(() => startSession(sessionId), 10000);
    return { success: false, error: err.message };
  }
}

/**
 * Reset a specific family member's WhatsApp session
 */
async function resetSession(sessionId) {
  const sess = sessions.get(sessionId) || config.FAMILY_MEMBERS.find(m => m.id === sessionId);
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
    console.error(`[WhatsApp ${sessionId}] Reset error:`, err);
    return { success: false, error: err.message };
  }
}

/**
 * Get status of all 6 Joint Family Sessions
 */
function getAllSessionsStatus() {
  const result = [];
  
  for (const m of config.FAMILY_MEMBERS) {
    const s = sessions.get(m.id);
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
        id: m.id,
        name: m.name,
        role: m.role,
        status: 'disconnected',
        hasQR: false,
        qrDataURL: null,
        user: null
      });
    }
  }

  return result;
}

/**
 * Start all Joint Family WhatsApp sessions concurrently
 */
async function startAllWhatsAppBots() {
  console.log(`\n============================================================`);
  console.log(`🚀 Starting Concurrent Multi-WhatsApp Connections for Joint Family...`);
  console.log(`============================================================\n`);

  for (let i = 0; i < config.FAMILY_MEMBERS.length; i++) {
    const member = config.FAMILY_MEMBERS[i];
    // Stagger slightly by 500ms so sockets initialize smoothly without spike
    setTimeout(() => {
      startSession(member.id);
    }, i * 500);
  }
}

function getStatus(sessionId = 'shiva') {
  const s = sessions.get(sessionId);
  return {
    status: s ? s.connectionStatus : 'disconnected',
    hasQR: s ? !!s.currentQRDataURL : false,
    qrDataURL: s ? s.currentQRDataURL : null,
    user: s && s.botUser ? { id: s.botUser.id, name: s.botUser.name } : null,
    sessionId,
    sessions: getAllSessionsStatus()
  };
}

module.exports = {
  startSession,
  resetSession,
  getAllSessionsStatus,
  startAllWhatsAppBots,
  startWhatsAppBot: startAllWhatsAppBots,
  getStatus
};
