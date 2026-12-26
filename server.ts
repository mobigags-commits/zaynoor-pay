import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  decryptSensitiveValue,
  hashApiSecret,
  hashPassword,
  isSessionSecretConfigured,
  revokeSessionToken,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import {
  appendAuditLog,
  applyBackupEnvelopeToDb,
  createBackupSnapshot,
  deleteBackupSnapshot,
  formatDbDate,
  generateCardPayload,
  getBackupFilePath,
  getDb,
  getStorageStats,
  mutateDb,
  sanitizeCurrency,
  sanitizeLanguage,
  seedStarterWorkspaceForUser,
  startBackupScheduler,
  verifyBackupSnapshot,
} from './server/store.ts';
import type { BackupFileEnvelope } from './server/store.ts';
import { CURRENCY_META } from './server/types.ts';
import type { Currency, UserRecord } from './server/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const DIST_DIR = path.resolve(__dirname, 'dist');

interface AuthedRequest extends Request {
  authUser?: {
    id: string;
    email: string;
    role: 'admin' | 'user';
    jti: string;
  };
}

function toSafeUser(u: UserRecord) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    businessName: u.businessName,
    raastId: u.raastId,
    preferredLanguage: u.preferredLanguage,
    preferredCurrency: u.preferredCurrency,
    createdAt: u.createdAt,
  };
}

function parsePositiveAmount(val: unknown): number | null {
  if (typeof val !== 'number' && typeof val !== 'string') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000_000) return null;
  return Math.round(num * 100) / 100;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getBaseAppUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Account no longer exists' });
    return;
  }
  req.authUser = {
    id: user.id,
    email: user.email,
    role: user.role,
    jti: payload.jti,
  };
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required for this action' });
    return;
  }
  next();
}

function computeUserWalletsPayload(userId: string) {
  const db = getDb();
  const currencies: Currency[] = ['PKR', 'USD', 'EUR', 'AED'];
  const wallets = {} as Record<Currency, { currency: Currency; symbol: string; balance: number; rateToPKR: number }>;

  for (const c of currencies) {
    const rec = db.wallets.find((w) => w.userId === userId && w.currency === c);
    wallets[c] = {
      currency: c,
      symbol: CURRENCY_META[c].symbol,
      balance: rec ? Math.round(rec.balance * 100) / 100 : 0,
      rateToPKR: CURRENCY_META[c].rateToPKR,
    };
  }

  const userTxns = db.transactions.filter((t) => t.userId === userId);
  let processedVolumePKR = 0;
  let incomingTotalPKR = 0;
  let outgoingTotalPKR = 0;
  let completedTransactions = 0;

  for (const t of userTxns) {
    const inPKR = t.amount * (CURRENCY_META[t.currency]?.rateToPKR ?? 1);
    processedVolumePKR += inPKR;
    if (t.type === 'incoming') incomingTotalPKR += inPKR;
    else outgoingTotalPKR += inPKR;
    if (t.status === 'completed') completedTransactions += 1;
  }

  const successRate =
    userTxns.length === 0 ? 100 : Math.round((completedTransactions / userTxns.length) * 10000) / 100;

  return {
    wallets,
    metrics: {
      processedVolumePKR: Math.round(processedVolumePKR * 100) / 100,
      incomingTotalPKR: Math.round(incomingTotalPKR * 100) / 100,
      outgoingTotalPKR: Math.round(outgoingTotalPKR * 100) / 100,
      totalTransactions: userTxns.length,
      completedTransactions,
      successRate,
    },
  };
}

// Initialize DB & backup scheduler
getDb();
startBackupScheduler();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline security headers (without X-Frame-Options so iframe preview works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Higher body limit strictly for backup JSON import
app.use('/api/backups/import', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '256kb' }));

// ==================== HEALTH ====================
app.get('/api/health', (_req, res) => {
  const db = getDb();
  const storage = getStorageStats(db);
  res.json({
    ok: true,
    service: 'zaynoorpay-backend',
    storageBytes: storage.dbSizeBytes,
    backupCount: storage.backupCount,
    sessionSecretConfigured: isSessionSecretConfigured(),
    timestamp: new Date().toISOString(),
  });
});

// ==================== AUTH & PROFILE ====================
app.get('/api/auth/status', (_req, res) => {
  const db = getDb();
  res.json({
    needsSetup: db.users.length === 0,
    userCount: db.users.length,
  });
});

app.post('/api/auth/register', async (req, res) => {
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = sanitizeText(req.body?.name, 80);
  const businessName = sanitizeText(req.body?.businessName, 80) || name;
  const preferredLanguage = sanitizeLanguage(req.body?.preferredLanguage);
  const preferredCurrency = sanitizeCurrency(req.body?.preferredCurrency);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Valid email address is required' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters' });
    return;
  }
  if (name.length < 2) {
    res.status(400).json({ error: 'Full name is required' });
    return;
  }

  try {
    const result = await mutateDb((db) => {
      if (db.users.some((u) => u.email === email)) {
        return { conflict: true as const };
      }
      const isFirstUser = db.users.length === 0;
      const nowIso = new Date().toISOString();
      const user: UserRecord = {
        id: `USR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        name,
        email,
        passwordHash: hashPassword(password),
        role: isFirstUser ? 'admin' : 'user',
        businessName,
        raastId: `${email.split('@')[0].replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}@zaynoor`,
        preferredLanguage,
        preferredCurrency,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.users.push(user);

      const { initialSecretKey } = seedStarterWorkspaceForUser(db, user);
      appendAuditLog(db, {
        userId: user.id,
        userEmail: user.email,
        action: isFirstUser ? 'auth.setup_admin' : 'auth.register',
        category: 'auth',
        summary: isFirstUser
          ? `Created owner admin account (${user.email}) with starter multi-currency wallet`
          : `Registered new user account (${user.email})`,
      });

      if (isFirstUser) {
        createBackupSnapshot(db, {
          label: 'Initial Workspace Setup Backup',
          trigger: 'auto',
          createdBy: user.email,
        });
      }

      return { conflict: false as const, user, initialSecretKey };
    });

    if (result.conflict) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const token = signSessionToken(result.user);
    res.status(201).json({
      token,
      user: toSafeUser(result.user),
      initialSecretKey: result.initialSecretKey,
    });
  } catch (err) {
    console.error('[Register Error]', err);
    res.status(500).json({ error: 'Unable to create account' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }

  const db = getDb();
  const user = db.users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  await mutateDb((currentDb) => {
    appendAuditLog(currentDb, {
      userId: user.id,
      userEmail: user.email,
      action: 'auth.login',
      category: 'auth',
      summary: `Signed in to ZaynoorPay (${user.email})`,
    });
  });

  const token = signSessionToken(user);
  res.json({
    token,
    user: toSafeUser(user),
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.authUser) {
    revokeSessionToken(req.authUser.jti);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.authUser!.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: toSafeUser(user) });
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const updated = await mutateDb((db) => {
    const user = db.users.find((u) => u.id === uid);
    if (!user) return null;
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      user.name = sanitizeText(req.body.name, 80);
    }
    if (typeof req.body?.businessName === 'string' && req.body.businessName.trim().length >= 2) {
      user.businessName = sanitizeText(req.body.businessName, 80);
    }
    if (typeof req.body?.raastId === 'string' && req.body.raastId.trim().length >= 3) {
      user.raastId = sanitizeText(req.body.raastId, 60);
    }
    if (req.body?.preferredLanguage === 'en' || req.body?.preferredLanguage === 'ur') {
      user.preferredLanguage = req.body.preferredLanguage;
    }
    if (req.body?.preferredCurrency) {
      user.preferredCurrency = sanitizeCurrency(req.body.preferredCurrency);
    }
    user.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      userId: user.id,
      userEmail: user.email,
      action: 'profile.update',
      category: 'auth',
      summary: `Updated profile settings for ${user.email}`,
    });
    return toSafeUser(user);
  });

  if (!updated) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: updated });
});

// ==================== WALLETS ====================
app.get('/api/wallets', requireAuth, (req: AuthedRequest, res) => {
  res.json(computeUserWalletsPayload(req.authUser!.id));
});

app.post('/api/wallets/deposit', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const amount = parsePositiveAmount(req.body?.amount);
  const currency = sanitizeCurrency(req.body?.currency);
  const source = sanitizeText(req.body?.source, 80) || 'Bank Transfer / Top-up';

  if (amount === null) {
    res.status(400).json({ error: 'Please enter a valid positive amount' });
    return;
  }

  const result = await mutateDb((db) => {
    let wallet = db.wallets.find((w) => w.userId === uid && w.currency === currency);
    if (!wallet) {
      wallet = { userId: uid, currency, balance: 0, updatedAt: new Date().toISOString() };
      db.wallets.push(wallet);
    }
    wallet.balance = Math.round((wallet.balance + amount) * 100) / 100;
    wallet.updatedAt = new Date().toISOString();

    const txn = {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      userId: uid,
      type: 'incoming' as const,
      title: `Wallet Top-Up (${currency})`,
      recipientOrSender: source,
      amount,
      currency,
      date: formatDbDate(),
      status: 'completed' as const,
      category: 'transfer' as const,
      rail: 'Deposit',
      fee: 0,
    };
    db.transactions.unshift(txn);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'wallet.deposit',
      category: 'wallet',
      summary: `Deposited ${amount} ${currency} via ${source}`,
    });
    return { txn };
  });

  res.status(201).json({
    transaction: result.txn,
    ...computeUserWalletsPayload(uid),
  });
});

app.post('/api/wallets/convert', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const fromCurrency = sanitizeCurrency(req.body?.fromCurrency);
  const toCurrency = sanitizeCurrency(req.body?.toCurrency);
  const amount = parsePositiveAmount(req.body?.amount);

  if (fromCurrency === toCurrency) {
    res.status(400).json({ error: 'Source and target currencies must be different' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Please enter a valid positive amount to convert' });
    return;
  }

  const outcome = await mutateDb((db) => {
    const fromWallet = db.wallets.find((w) => w.userId === uid && w.currency === fromCurrency);
    if (!fromWallet || fromWallet.balance < amount) {
      return { error: `Insufficient ${fromCurrency} balance` };
    }
    let toWallet = db.wallets.find((w) => w.userId === uid && w.currency === toCurrency);
    if (!toWallet) {
      toWallet = { userId: uid, currency: toCurrency, balance: 0, updatedAt: new Date().toISOString() };
      db.wallets.push(toWallet);
    }

    const amountInPKR = amount * CURRENCY_META[fromCurrency].rateToPKR;
    const convertedAmount = Math.round((amountInPKR / CURRENCY_META[toCurrency].rateToPKR) * 100) / 100;
    const nowIso = new Date().toISOString();
    const dateStr = formatDbDate();

    fromWallet.balance = Math.round((fromWallet.balance - amount) * 100) / 100;
    fromWallet.updatedAt = nowIso;
    toWallet.balance = Math.round((toWallet.balance + convertedAmount) * 100) / 100;
    toWallet.updatedAt = nowIso;

    const ref = `FX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    db.transactions.unshift(
      {
        id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
        userId: uid,
        type: 'incoming',
        title: `FX Conversion from ${fromCurrency}`,
        recipientOrSender: 'ZaynoorPay FX Desk',
        amount: convertedAmount,
        currency: toCurrency,
        date: dateStr,
        status: 'completed',
        category: 'transfer',
        rail: 'FX Swap',
        fee: 0,
        reference: ref,
      },
      {
        id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
        userId: uid,
        type: 'outgoing',
        title: `FX Conversion to ${toCurrency}`,
        recipientOrSender: 'ZaynoorPay FX Desk',
        amount,
        currency: fromCurrency,
        date: dateStr,
        status: 'completed',
        category: 'transfer',
        rail: 'FX Swap',
        fee: 0,
        reference: ref,
      }
    );

    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'wallet.convert',
      category: 'wallet',
      summary: `Converted ${amount} ${fromCurrency} → ${convertedAmount} ${toCurrency} (${ref})`,
    });

    return { convertedAmount, reference: ref };
  });

  if ('error' in outcome) {
    res.status(400).json({ error: outcome.error });
    return;
  }

  res.json({
    ...outcome,
    ...computeUserWalletsPayload(uid),
  });
});

// ==================== TRANSACTIONS ====================
app.get('/api/transactions/export/csv', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const rows = db.transactions.filter((t) => t.userId === uid);
  const header = ['Ref ID', 'Type', 'Title', 'Counterparty', 'Amount', 'Currency', 'Status', 'Category', 'Date'];
  const lines = [
    header.map(csvEscape).join(','),
    ...rows.map((t) =>
      [t.id, t.type, t.title, t.recipientOrSender, t.amount, t.currency, t.status, t.category, t.date]
        .map(csvEscape)
        .join(',')
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="zaynoorpay-transactions.csv"');
  res.send(lines.join('\n'));
});

app.get('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const search = sanitizeText(req.query.search, 100).toLowerCase();
  const category = sanitizeText(req.query.category, 30);
  const type = sanitizeText(req.query.type, 20);
  const currency = sanitizeText(req.query.currency, 10);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

  let list = db.transactions.filter((t) => t.userId === uid);
  if (search) {
    list = list.filter(
      (t) =>
        t.title.toLowerCase().includes(search) ||
        t.recipientOrSender.toLowerCase().includes(search) ||
        t.id.toLowerCase().includes(search)
    );
  }
  if (category && category !== 'all') {
    list = list.filter((t) => t.category === category);
  }
  if (type === 'incoming' || type === 'outgoing') {
    list = list.filter((t) => t.type === type);
  }
  if (currency && currency !== 'all') {
    list = list.filter((t) => t.currency === currency);
  }

  res.json({
    transactions: list.slice(0, limit),
    total: list.length,
  });
});

app.get('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const txn = db.transactions.find((t) => t.id === req.params.id && t.userId === uid);
  if (!txn) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }
  res.json({ transaction: txn });
});

app.post('/api/transactions/send', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const recipient = sanitizeText(req.body?.recipient, 120);
  const amount = parsePositiveAmount(req.body?.amount);
  const currency = sanitizeCurrency(req.body?.currency);
  const note = sanitizeText(req.body?.note, 120) || 'Instant Payment Transfer';
  const rail = sanitizeText(req.body?.rail, 40) || 'Raast';

  if (recipient.length < 3) {
    res.status(400).json({ error: 'Please enter a valid recipient (Raast ID, IBAN, phone, or email)' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Please enter a valid positive transfer amount' });
    return;
  }

  const result = await mutateDb((db) => {
    const wallet = db.wallets.find((w) => w.userId === uid && w.currency === currency);
    if (!wallet || wallet.balance < amount) {
      return { error: `Insufficient ${currency} balance` };
    }
    wallet.balance = Math.round((wallet.balance - amount) * 100) / 100;
    wallet.updatedAt = new Date().toISOString();

    const txn = {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      userId: uid,
      type: 'outgoing' as const,
      title: note,
      recipientOrSender: recipient,
      amount,
      currency,
      date: formatDbDate(),
      status: 'completed' as const,
      category: 'transfer' as const,
      rail,
      fee: 0,
      reference: `REF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    };
    db.transactions.unshift(txn);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'transfer.send',
      category: 'transfer',
      summary: `Sent ${amount} ${currency} to ${recipient} (${txn.id})`,
    });
    return { txn };
  });

  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.status(201).json({
    transaction: result.txn,
    ...computeUserWalletsPayload(uid),
  });
});

// ==================== PAYMENT LINKS ====================
app.get('/api/payment-links', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const links = db.paymentLinks.filter((l) => l.userId === uid);
  res.json({ paymentLinks: links });
});

app.post('/api/payment-links', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const amount = parsePositiveAmount(req.body?.amount);
  const currency = sanitizeCurrency(req.body?.currency);
  const description = sanitizeText(req.body?.description, 160) || 'ZaynoorPay Invoice';

  if (amount === null) {
    res.status(400).json({ error: 'Valid positive amount is required' });
    return;
  }

  const slug = crypto.randomBytes(5).toString('hex');
  const url = `${getBaseAppUrl(req)}/?pay=${slug}&amount=${amount}&curr=${currency}`;
  const qrPayload = `zaynoorpay://pay?slug=${slug}&amount=${amount}&currency=${currency}`;

  const link = await mutateDb((db) => {
    const rec = {
      id: `PL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: uid,
      slug,
      url,
      amount,
      currency,
      description,
      status: 'active' as const,
      qrPayload,
      createdAt: new Date().toISOString(),
    };
    db.paymentLinks.unshift(rec);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'payment_link.create',
      category: 'merchant',
      summary: `Created payment link ${rec.id} for ${amount} ${currency}`,
    });
    return rec;
  });

  res.status(201).json({ paymentLink: link });
});

app.post('/api/payment-links/:id/pay', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const payerName = sanitizeText(req.body?.payerName, 80) || 'Online Customer Checkout';

  const result = await mutateDb((db) => {
    const link = db.paymentLinks.find((l) => l.id === req.params.id && l.userId === uid);
    if (!link) return { error: 'Payment link not found', status: 404 };
    if (link.status !== 'active') return { error: `Payment link is ${link.status}`, status: 400 };

    let wallet = db.wallets.find((w) => w.userId === uid && w.currency === link.currency);
    if (!wallet) {
      wallet = { userId: uid, currency: link.currency, balance: 0, updatedAt: new Date().toISOString() };
      db.wallets.push(wallet);
    }
    wallet.balance = Math.round((wallet.balance + link.amount) * 100) / 100;
    wallet.updatedAt = new Date().toISOString();

    const txn = {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      userId: uid,
      type: 'incoming' as const,
      title: `Payment Link: ${link.description}`,
      recipientOrSender: payerName,
      amount: link.amount,
      currency: link.currency,
      date: formatDbDate(),
      status: 'completed' as const,
      category: 'merchant' as const,
      rail: 'Payment Link',
      fee: 0,
      reference: link.id,
    };
    db.transactions.unshift(txn);
    link.status = 'paid';
    link.paidAt = new Date().toISOString();
    link.transactionId = txn.id;

    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'payment_link.paid',
      category: 'merchant',
      summary: `Settled payment link ${link.id} (+${link.amount} ${link.currency})`,
    });
    return { link, txn };
  });

  if ('error' in result) {
    res.status(result.status ?? 400).json({ error: result.error });
    return;
  }

  res.json({
    paymentLink: result.link,
    transaction: result.txn,
    ...computeUserWalletsPayload(uid),
  });
});

app.patch('/api/payment-links/:id', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const desiredStatus = req.body?.status;
  if (desiredStatus !== 'active' && desiredStatus !== 'disabled') {
    res.status(400).json({ error: 'Status must be active or disabled' });
    return;
  }

  const updated = await mutateDb((db) => {
    const link = db.paymentLinks.find((l) => l.id === req.params.id && l.userId === uid);
    if (!link) return { error: 'Payment link not found', status: 404 };
    if (link.status === 'paid') return { error: 'Paid links cannot be modified', status: 400 };
    link.status = desiredStatus;
    return { link };
  });

  if ('error' in updated) {
    res.status(updated.status ?? 400).json({ error: updated.error });
    return;
  }
  res.json({ paymentLink: updated.link });
});

app.delete('/api/payment-links/:id', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const deleted = await mutateDb((db) => {
    const idx = db.paymentLinks.findIndex((l) => l.id === req.params.id && l.userId === uid);
    if (idx === -1) return false;
    const [removed] = db.paymentLinks.splice(idx, 1);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'payment_link.delete',
      category: 'merchant',
      summary: `Deleted payment link ${removed.id}`,
    });
    return true;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Payment link not found' });
    return;
  }
  res.json({ ok: true });
});

// ==================== VIRTUAL CARDS ====================
function toSafeCard(card: ReturnType<typeof getDb>['cards'][number]) {
  return {
    id: card.id,
    userId: card.userId,
    label: card.label,
    cardholder: card.cardholder,
    brand: card.brand,
    last4: card.last4,
    maskedNumber: `•••• •••• •••• ${card.last4}`,
    expiry: card.expiry,
    frozen: card.frozen,
    monthlyLimit: card.monthlyLimit,
    onlinePaymentsEnabled: card.onlinePaymentsEnabled,
    internationalEnabled: card.internationalEnabled,
    createdAt: card.createdAt,
  };
}

app.get('/api/cards', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const cards = db.cards.filter((c) => c.userId === uid).map(toSafeCard);
  res.json({ cards });
});

app.post('/api/cards', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const label = sanitizeText(req.body?.label, 50) || 'Business Virtual Card';
  const monthlyLimitRaw = Number(req.body?.monthlyLimit);
  const monthlyLimit =
    Number.isFinite(monthlyLimitRaw) && monthlyLimitRaw >= 10000 && monthlyLimitRaw <= 1_000_000
      ? Math.round(monthlyLimitRaw)
      : 250000;

  const created = await mutateDb((db) => {
    const userCards = db.cards.filter((c) => c.userId === uid);
    if (userCards.length >= 10) {
      return { error: 'Maximum of 10 virtual cards allowed per account' };
    }
    const user = db.users.find((u) => u.id === uid);
    const holder = user?.businessName || user?.name || 'ZAYNOOR ENTERPRISE';
    const payload = generateCardPayload(holder, label, monthlyLimit);
    const nowIso = new Date().toISOString();
    const record = {
      ...payload,
      userId: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.cards.unshift(record);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'card.create',
      category: 'card',
      summary: `Issued virtual card ${record.id} (•••• ${record.last4})`,
    });
    return { card: toSafeCard(record) };
  });

  if ('error' in created) {
    res.status(400).json({ error: created.error });
    return;
  }
  res.status(201).json(created);
});

app.post('/api/cards/:id/reveal', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const card = db.cards.find((c) => c.id === req.params.id && c.userId === uid);
  if (!card) {
    res.status(404).json({ error: 'Card not found' });
    return;
  }
  const number = decryptSensitiveValue(card.numberEnc);
  const cvv = decryptSensitiveValue(card.cvvEnc);
  if (!number || !cvv) {
    res.status(409).json({
      error:
        'Card vault key changed after restart because SESSION_SECRET is unset. Set SESSION_SECRET in environment variables or issue a new card.',
    });
    return;
  }

  await mutateDb((currentDb) => {
    appendAuditLog(currentDb, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'card.reveal',
      category: 'card',
      summary: `Viewed sensitive PAN/CVV for card ${card.id} (•••• ${card.last4})`,
    });
  });

  res.json({
    details: {
      id: card.id,
      number,
      cvv,
      expiry: card.expiry,
      cardholder: card.cardholder,
    },
  });
});

app.patch('/api/cards/:id', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const updated = await mutateDb((db) => {
    const card = db.cards.find((c) => c.id === req.params.id && c.userId === uid);
    if (!card) return null;
    const changes: string[] = [];

    if (typeof req.body?.frozen === 'boolean') {
      card.frozen = req.body.frozen;
      changes.push(card.frozen ? 'frozen' : 'unfrozen');
    }
    if (typeof req.body?.monthlyLimit === 'number' && Number.isFinite(req.body.monthlyLimit)) {
      card.monthlyLimit = Math.min(1_000_000, Math.max(10_000, Math.round(req.body.monthlyLimit)));
      changes.push(`limit=Rs.${card.monthlyLimit}`);
    }
    if (typeof req.body?.onlinePaymentsEnabled === 'boolean') {
      card.onlinePaymentsEnabled = req.body.onlinePaymentsEnabled;
      changes.push(`online=${card.onlinePaymentsEnabled}`);
    }
    if (typeof req.body?.internationalEnabled === 'boolean') {
      card.internationalEnabled = req.body.internationalEnabled;
      changes.push(`intl=${card.internationalEnabled}`);
    }
    if (typeof req.body?.label === 'string' && req.body.label.trim().length >= 2) {
      card.label = sanitizeText(req.body.label, 50);
    }
    card.updatedAt = new Date().toISOString();

    if (changes.length > 0) {
      appendAuditLog(db, {
        userId: uid,
        userEmail: req.authUser!.email,
        action: 'card.update',
        category: 'card',
        summary: `Updated card ${card.id}: ${changes.join(', ')}`,
      });
    }
    return toSafeCard(card);
  });

  if (!updated) {
    res.status(404).json({ error: 'Card not found' });
    return;
  }
  res.json({ card: updated });
});

app.delete('/api/cards/:id', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const deleted = await mutateDb((db) => {
    const idx = db.cards.findIndex((c) => c.id === req.params.id && c.userId === uid);
    if (idx === -1) return false;
    const [removed] = db.cards.splice(idx, 1);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'card.delete',
      category: 'card',
      summary: `Removed virtual card ${removed.id} (•••• ${removed.last4})`,
    });
    return true;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Card not found' });
    return;
  }
  res.json({ ok: true });
});

// ==================== MERCHANT GATEWAY & API KEYS ====================
app.get('/api/merchant/keys', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const merchant = db.merchants.find((m) => m.userId === uid);
  if (!merchant) {
    res.status(404).json({ error: 'Merchant profile not found' });
    return;
  }
  res.json({
    settings: {
      userId: merchant.userId,
      publishableKey: merchant.publishableKey,
      secretKeyPrefix: merchant.secretKeyPrefix,
      secretKeyLast4: merchant.secretKeyLast4,
      mode: merchant.mode,
      webhookUrl: merchant.webhookUrl,
      webhookEvents: merchant.webhookEvents,
      updatedAt: merchant.updatedAt,
    },
  });
});

app.post('/api/merchant/keys/rotate', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const result = await mutateDb((db) => {
    const merchant = db.merchants.find((m) => m.userId === uid);
    if (!merchant) return null;

    createBackupSnapshot(db, {
      label: 'Pre-Key-Rotation Auto Backup',
      trigger: 'auto',
      createdBy: req.authUser!.email,
    });

    const prefix = merchant.mode === 'live' ? 'zp_live' : 'zp_test';
    const newPk = `${prefix}_pk_${crypto.randomBytes(12).toString('hex')}`;
    const newSk = `${prefix}_sk_${crypto.randomBytes(18).toString('hex')}`;

    merchant.publishableKey = newPk;
    merchant.secretKeyHash = hashApiSecret(newSk);
    merchant.secretKeyPrefix = newSk.slice(0, 14);
    merchant.secretKeyLast4 = newSk.slice(-4);
    merchant.updatedAt = new Date().toISOString();

    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'merchant.rotate_keys',
      category: 'merchant',
      summary: `Rotated merchant API keys (${merchant.mode} mode)`,
    });

    return {
      newSecretKey: newSk,
      settings: {
        userId: merchant.userId,
        publishableKey: merchant.publishableKey,
        secretKeyPrefix: merchant.secretKeyPrefix,
        secretKeyLast4: merchant.secretKeyLast4,
        mode: merchant.mode,
        webhookUrl: merchant.webhookUrl,
        webhookEvents: merchant.webhookEvents,
        updatedAt: merchant.updatedAt,
      },
    };
  });

  if (!result) {
    res.status(404).json({ error: 'Merchant profile not found' });
    return;
  }
  res.json(result);
});

app.patch('/api/merchant/settings', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const webhookUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim().slice(0, 240) : undefined;
  const mode = req.body?.mode;

  if (webhookUrl !== undefined && !isSafeWebhookUrl(webhookUrl)) {
    res.status(400).json({ error: 'Webhook URL must be a public http(s) endpoint (localhost/private IPs blocked)' });
    return;
  }

  const updated = await mutateDb((db) => {
    const merchant = db.merchants.find((m) => m.userId === uid);
    if (!merchant) return null;
    if (webhookUrl !== undefined) merchant.webhookUrl = webhookUrl;
    if (mode === 'sandbox' || mode === 'live') merchant.mode = mode;
    if (Array.isArray(req.body?.webhookEvents)) {
      const allowed = ['payment.succeeded', 'payment.failed', 'transfer.completed', 'card.frozen'];
      merchant.webhookEvents = req.body.webhookEvents.filter(
        (ev: unknown): ev is string => typeof ev === 'string' && allowed.includes(ev)
      );
    }
    merchant.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'merchant.settings',
      category: 'merchant',
      summary: `Updated merchant gateway settings (mode=${merchant.mode})`,
    });
    return {
      userId: merchant.userId,
      publishableKey: merchant.publishableKey,
      secretKeyPrefix: merchant.secretKeyPrefix,
      secretKeyLast4: merchant.secretKeyLast4,
      mode: merchant.mode,
      webhookUrl: merchant.webhookUrl,
      webhookEvents: merchant.webhookEvents,
      updatedAt: merchant.updatedAt,
    };
  });

  if (!updated) {
    res.status(404).json({ error: 'Merchant profile not found' });
    return;
  }
  res.json({ settings: updated });
});

app.get('/api/merchant/sessions', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const db = getDb();
  const sessions = db.checkoutSessions.filter((s) => s.userId === uid);
  res.json({ sessions });
});

app.post('/api/merchant/sessions', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const amount = parsePositiveAmount(req.body?.amount);
  const currency = sanitizeCurrency(req.body?.currency);
  const customerEmail = sanitizeText(req.body?.customerEmail, 120) || 'buyer@example.com';
  const description = sanitizeText(req.body?.description, 160) || 'Merchant API Checkout Session';

  if (amount === null) {
    res.status(400).json({ error: 'Valid positive amount is required' });
    return;
  }

  const session = await mutateDb((db) => {
    const id = `cs_${crypto.randomBytes(6).toString('hex')}`;
    const rec = {
      id,
      userId: uid,
      amount,
      currency,
      customerEmail,
      description,
      paymentMethods: ['raast', 'card', 'bank_transfer'],
      status: 'open' as const,
      checkoutUrl: `${getBaseAppUrl(req)}/?session=${id}`,
      createdAt: new Date().toISOString(),
    };
    db.checkoutSessions.unshift(rec);
    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'merchant.session_create',
      category: 'merchant',
      summary: `Created checkout session ${id} (${amount} ${currency})`,
    });
    return rec;
  });

  res.status(201).json({ session });
});

app.post('/api/merchant/sessions/:id/settle', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const result = await mutateDb((db) => {
    const session = db.checkoutSessions.find((s) => s.id === req.params.id && s.userId === uid);
    if (!session) return { error: 'Checkout session not found', status: 404 };
    if (session.status !== 'open') return { error: `Session already ${session.status}`, status: 400 };

    let wallet = db.wallets.find((w) => w.userId === uid && w.currency === session.currency);
    if (!wallet) {
      wallet = { userId: uid, currency: session.currency, balance: 0, updatedAt: new Date().toISOString() };
      db.wallets.push(wallet);
    }
    wallet.balance = Math.round((wallet.balance + session.amount) * 100) / 100;
    wallet.updatedAt = new Date().toISOString();

    const txn = {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      userId: uid,
      type: 'incoming' as const,
      title: `Checkout Session: ${session.description}`,
      recipientOrSender: session.customerEmail,
      amount: session.amount,
      currency: session.currency,
      date: formatDbDate(),
      status: 'completed' as const,
      category: 'merchant' as const,
      rail: 'Merchant API',
      fee: 0,
      reference: session.id,
    };
    db.transactions.unshift(txn);
    session.status = 'paid';
    session.settledAt = new Date().toISOString();
    session.transactionId = txn.id;

    appendAuditLog(db, {
      userId: uid,
      userEmail: req.authUser!.email,
      action: 'merchant.session_paid',
      category: 'merchant',
      summary: `Settled checkout session ${session.id} (+${session.amount} ${session.currency})`,
    });
    return { session, txn };
  });

  if ('error' in result) {
    res.status(result.status ?? 400).json({ error: result.error });
    return;
  }
  res.json({
    session: result.session,
    transaction: result.txn,
    ...computeUserWalletsPayload(uid),
  });
});

// ==================== BACKUPS & RESTORE ====================
app.get('/api/backups', requireAuth, requireAdmin, (_req, res) => {
  const db = getDb();
  res.json({
    backups: db.backups,
    settings: db.backupSettings,
    storage: getStorageStats(db),
  });
});

app.post('/api/backups', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const label = sanitizeText(req.body?.label, 80) || 'Manual Backup Snapshot';
  const meta = await mutateDb((db) => {
    const created = createBackupSnapshot(db, {
      label,
      trigger: 'manual',
      createdBy: req.authUser!.email,
    });
    appendAuditLog(db, {
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      action: 'backup.create',
      category: 'backup',
      summary: `Created manual backup "${created.label}" (${created.id})`,
    });
    return created;
  });

  const db = getDb();
  res.status(201).json({
    backup: meta,
    storage: getStorageStats(db),
  });
});

app.get('/api/backups/:id/verify', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const result = verifyBackupSnapshot(db, String(req.params.id));
  res.json(result);
});

app.get('/api/backups/:id/download', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const found = getBackupFilePath(db, String(req.params.id));
  if (!found) {
    res.status(404).json({ error: 'Backup snapshot not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${found.meta.filename}"`);
  fs.createReadStream(found.fullPath).pipe(res);
});

app.post('/api/backups/:id/restore', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const backupId = String(req.params.id);
  const db = getDb();
  const found = getBackupFilePath(db, backupId);
  if (!found) {
    res.status(404).json({ error: 'Backup snapshot not found' });
    return;
  }

  try {
    const raw = fs.readFileSync(found.fullPath, 'utf8');
    const envelope = JSON.parse(raw) as BackupFileEnvelope;
    const preRestore = await mutateDb((currentDb) =>
      applyBackupEnvelopeToDb(currentDb, envelope, req.authUser!.email)
    );
    res.json({
      ok: true,
      restoredFrom: found.meta.id,
      safetyBackup: preRestore,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed' });
  }
});

app.post('/api/backups/import', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const envelope = req.body as BackupFileEnvelope;
    const preRestore = await mutateDb((currentDb) =>
      applyBackupEnvelopeToDb(currentDb, envelope, req.authUser!.email)
    );
    res.json({
      ok: true,
      safetyBackup: preRestore,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid backup file' });
  }
});

app.patch('/api/backups/settings', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const settings = await mutateDb((db) => {
    if (typeof req.body?.autoBackupEnabled === 'boolean') {
      db.backupSettings.autoBackupEnabled = req.body.autoBackupEnabled;
    }
    if (typeof req.body?.intervalHours === 'number' && Number.isFinite(req.body.intervalHours)) {
      db.backupSettings.intervalHours = Math.min(168, Math.max(1, Math.round(req.body.intervalHours)));
    }
    if (typeof req.body?.maxBackups === 'number' && Number.isFinite(req.body.maxBackups)) {
      db.backupSettings.maxBackups = Math.min(100, Math.max(3, Math.round(req.body.maxBackups)));
    }
    appendAuditLog(db, {
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      action: 'backup.settings',
      category: 'backup',
      summary: `Updated backup policy (auto=${db.backupSettings.autoBackupEnabled}, interval=${db.backupSettings.intervalHours}h, keep=${db.backupSettings.maxBackups})`,
    });
    return db.backupSettings;
  });

  res.json({ settings });
});

app.delete('/api/backups/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const ok = await mutateDb((db) => {
    const removed = deleteBackupSnapshot(db, String(req.params.id));
    if (removed) {
      appendAuditLog(db, {
        userId: req.authUser!.id,
        userEmail: req.authUser!.email,
        action: 'backup.delete',
        category: 'backup',
        summary: `Deleted backup snapshot ${req.params.id}`,
      });
    }
    return removed;
  });

  if (!ok) {
    res.status(404).json({ error: 'Backup snapshot not found' });
    return;
  }
  res.json({ ok: true });
});

// ==================== AUDIT LOGS ====================
app.get('/api/audit-logs', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
  const logs =
    req.authUser!.role === 'admin'
      ? db.auditLogs.slice(0, limit)
      : db.auditLogs.filter((l) => l.userId === req.authUser!.id).slice(0, limit);
  res.json({ logs });
});

// Return JSON 404 for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (fs.existsSync(DIST_DIR)) {
      app.use(express.static(DIST_DIR));
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api')) {
          next();
          return;
        }
        res.sendFile(path.join(DIST_DIR, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ZaynoorPay] Full-stack server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('[ZaynoorPay] Fatal server startup error:', err);
  process.exit(1);
});
