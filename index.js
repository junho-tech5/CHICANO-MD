'use strict';

const express = require('express');
const path = require('path');
const rateLimit = require('express-rate-limit');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = Number(process.env.PORT || 3000);
const BOT_NAME = process.env.BOT_NAME || 'CHICANO-MD';
const PREFIX = process.env.PREFIX || '.';
const PAIRING_TTL_MS = 60_000;
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

let sock = null;
let connected = false;
let connecting = false;
let activePairing = null;
let pairingTimer = null;
let lastPairRequestAt = 0;

const pairingLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Trop de demandes. Réessaie dans quelques minutes.' }
});

function normalizePhone(value) {
  // International format, digits only, 8–15 digits; do not include +.
  const phone = String(value || '').replace(/[^\d]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(phone)) return null;
  return phone;
}

function publicStatus() {
  return {
    bot: BOT_NAME,
    connected,
    connecting,
    pairing: Boolean(activePairing && Date.now() < activePairing.expiresAt),
    expiresAt: activePairing ? activePairing.expiresAt : null
  };
}

function clearPairing() {
  if (pairingTimer) clearTimeout(pairingTimer);
  pairingTimer = null;
  activePairing = null;
}

async function startSocket(phone) {
  if (connecting) throw new Error('Une connexion est déjà en cours.');
  connecting = true;
  connected = false;

  const authDir = path.join(__dirname, 'sessions', 'auth');
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch (e) {
    logger.warn({ err: e }, 'Could not fetch latest WhatsApp Web version; using library default');
  }

  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    browser: [BOT_NAME, 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      connected = true;
      connecting = false;
      clearPairing();
      logger.info('WhatsApp connected');
    }

    if (connection === 'close') {
      connected = false;
      connecting = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode !== DisconnectReason.loggedOut) {
        logger.warn({ statusCode }, 'WhatsApp connection closed; reconnecting');
        setTimeout(() => {
          if (!connected && !connecting) {
            startSocket().catch(err => logger.error({ err }, 'Reconnect failed'));
          }
        }, 5000);
      } else {
        logger.warn('WhatsApp logged out. Remove the saved session before pairing again.');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) {
      if (!message.message || message.key.fromMe || message.key.remoteJid === 'status@broadcast') continue;
      const jid = message.key.remoteJid;
      const text = message.message.conversation ||
        message.message.extendedTextMessage?.text ||
        message.message.imageMessage?.caption ||
        '';
      if (!text.startsWith(PREFIX)) continue;

      const [command] = text.slice(PREFIX.length).trim().split(/\s+/);
      let reply;
      switch ((command || '').toLowerCase()) {
        case 'menu':
          reply = `╭─「 ${BOT_NAME} 」\n│ ${PREFIX}menu - afficher le menu\n│ ${PREFIX}ping - tester le bot\n│ ${PREFIX}alive - état du bot\n╰────────────`;
          break;
        case 'ping':
          reply = 'Pong! 🏓';
          break;
        case 'alive':
          reply = `✅ ${BOT_NAME} est en ligne.`;
          break;
        default:
          reply = `Commande inconnue. Tape ${PREFIX}menu`;
      }
      try {
        await sock.sendMessage(jid, { text: reply }, { quoted: message });
      } catch (err) {
        logger.error({ err }, 'Could not send command response');
      }
    }
  });

  // Pairing codes are only requested for a fresh, unregistered session.
  if (!state.creds.registered && phone) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    const code = await sock.requestPairingCode(phone);
    connecting = false;
    return code;
  }

  connecting = false;
  return null;
}

app.get('/api/health', (_req, res) => res.json({ ok: true, ...publicStatus() }));
app.get('/api/status', (_req, res) => res.json(publicStatus()));

app.post('/api/pair', pairingLimiter, async (req, res) => {
  try {
    const secret = process.env.PAIRING_SECRET;
    if (secret && req.get('x-pairing-secret') !== secret) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }

    if (connected) return res.status(409).json({ error: 'Le bot est déjà connecté.' });
    if (connecting) return res.status(409).json({ error: 'Connexion en cours. Patiente quelques secondes.' });

    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ error: 'Numéro invalide. Utilise le format international sans + ni espaces.' });

    const now = Date.now();
    if (now - lastPairRequestAt < 15_000) {
      return res.status(429).json({ error: 'Attends 15 secondes avant une nouvelle demande.' });
    }
    lastPairRequestAt = now;

    clearPairing();
    const code = await startSocket(phone);
    if (!code) return res.status(409).json({ error: 'Une session existe déjà. Vérifie le statut du bot.' });

    const expiresAt = Date.now() + PAIRING_TTL_MS;
    activePairing = { code, expiresAt };
    pairingTimer = setTimeout(() => {
      activePairing = null;
      pairingTimer = null;
    }, PAIRING_TTL_MS);

    res.json({ code: code.match(/.{1,4}/g)?.join('-') || code, expiresAt, ttlSeconds: 60 });
  } catch (err) {
    connecting = false;
    logger.error({ err }, 'Pairing request failed');
    res.status(500).json({ error: 'Impossible de générer le code. Vérifie le numéro et réessaie.' });
  }
});

app.get('/api/pair/status', (_req, res) => {
  res.json({ ...publicStatus(), codeVisible: Boolean(activePairing) });
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`${BOT_NAME} web server listening on ${PORT}`);
});

// If a saved session is present, attempt to restore it at startup.
(async () => {
  const fs = require('fs');
  const authDir = path.join(__dirname, 'sessions', 'auth');
  if (fs.existsSync(authDir) && fs.readdirSync(authDir).length > 0) {
    try {
      await startSocket();
    } catch (err) {
      connecting = false;
      logger.error({ err }, 'Saved-session startup failed');
    }
  }
})();
