import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encryptSensitiveValue, hashApiSecret } from './auth.ts';
import type {
  AuditLogRecord,
  BackupMetaRecord,
  Currency,
  DatabaseSchema,
  Language,
  UserRecord,
} from './types.ts';

const SCHEMA_VERSION = 1;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

function resolveDataDir(): string {
  const custom = process.env.DATA_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
export const DB_FILE = path.join(DATA_DIR, 'zaynoorpay-db.json');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
  }
}

function createEmptyDb(): DatabaseSchema {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    users: [],
    wallets: [],
    transactions: [],
    paymentLinks: [],
    cards: [],
    merchants: [],
    checkoutSessions: [],
    beneficiaries: [],
    webhookLogs: [],
    auditLogs: [],
    backupSettings: {
      autoBackupEnabled: true,
      intervalHours: 6,
      maxBackups: 20,
      lastBackupAt: null,
      lastBackupId: null,
    },
    backups: [],
  };
}

function atomicWriteJson(targetPath: string, payload: unknown): number {
  ensureDirectories();
  const content = JSON.stringify(payload, null, 2);
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
  return Buffer.byteLength(content, 'utf8');
}

function computeChecksum(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function sanitizeBackupPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(filename)) return null;
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
  return resolved;
}

let dbCache: DatabaseSchema | null = null;
let writeChain: Promise<unknown> = Promise.resolve();
let schedulerTimer: NodeJS.Timeout | null = null;

function loadDbFromDisk(): DatabaseSchema {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const empty = createEmptyDb();
    atomicWriteJson(DB_FILE, empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.users)) {
      throw new Error('Invalid database structure');
    }
    const base = createEmptyDb();
    return {
      ...base,
      ...parsed,
      backupSettings: {
        ...base.backupSettings,
        ...(parsed.backupSettings ?? {}),
      },
      backups: Array.isArray(parsed.backups) ? parsed.backups : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
      wallets: Array.isArray(parsed.wallets) ? parsed.wallets : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      paymentLinks: Array.isArray(parsed.paymentLinks) ? parsed.paymentLinks : [],
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      merchants: Array.isArray(parsed.merchants) ? parsed.merchants : [],
      checkoutSessions: Array.isArray(parsed.checkoutSessions) ? parsed.checkoutSessions : [],
      beneficiaries: Array.isArray(parsed.beneficiaries) ? parsed.beneficiaries : [],
      webhookLogs: Array.isArray(parsed.webhookLogs) ? parsed.webhookLogs : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch (err) {
    console.error('[ZaynoorPay DB] Failed to load primary DB, checking latest backup:', err);
    const recovered = tryRecoverFromLatestBackup();
    if (recovered) return recovered;
    const fresh = createEmptyDb();
    atomicWriteJson(DB_FILE, fresh);
    return fresh;
  }
}

function tryRecoverFromLatestBackup(): DatabaseSchema | null {
  try {
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();
    for (const file of files) {
      const fullPath = sanitizeBackupPath(file);
      if (!fullPath) continue;
      const raw = fs.readFileSync(fullPath, 'utf8');
      const envelope = JSON.parse(raw) as { data?: DatabaseSchema; checksum?: string };
      if (!envelope?.data || !envelope.checksum) continue;
      const computed = computeChecksum(JSON.stringify(envelope.data));
      if (computed === envelope.checksum && Array.isArray(envelope.data.users)) {
        console.info(`[ZaynoorPay DB] Automatically recovered database from backup: ${file}`);
        atomicWriteJson(DB_FILE, envelope.data);
        return envelope.data;
      }
    }
  } catch {
    // Ignore recovery error
  }
  return null;
}

export function getDb(): DatabaseSchema {
  if (!dbCache) {
    dbCache = loadDbFromDisk();
  }
  return dbCache;
}

export function mutateDb<T>(fn: (db: DatabaseSchema) => T): Promise<T> {
  const run = writeChain.then(() => {
    const db = getDb();
    const result = fn(db);
    db.updatedAt = new Date().toISOString();
    atomicWriteJson(DB_FILE, db);
    return result;
  });
  writeChain = run.catch(() => {});
  return run;
}

export function appendAuditLog(
  db: DatabaseSchema,
  entry: {
    userId: string;
    userEmail: string;
    action: string;
    category: AuditLogRecord['category'];
    summary: string;
  }
): void {
  const record: AuditLogRecord = {
    id: `AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: entry.userId,
    userEmail: entry.userEmail,
    action: entry.action,
    category: entry.category,
    summary: entry.summary,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(record);
  if (db.auditLogs.length > 500) {
    db.auditLogs.length = 500;
  }
}

export function makePublicHandle(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  if (cleaned.length >= 3) return cleaned;
  return `zp-${crypto.randomBytes(3).toString('hex')}`;
}

export function seedStarterWorkspaceForUser(db: DatabaseSchema, user: UserRecord): {
  initialPublishableKey: string;
  initialSecretKey: string;
} {
  const nowIso = new Date().toISOString();

  if (typeof user.hideBalance !== 'boolean') {
    user.hideBalance = false;
  }
  if (!user.publicHandle) {
    const base = makePublicHandle(user.businessName || user.name || user.email.split('@')[0] || 'merchant');
    let candidate = base;
    let suffix = 1;
    while (db.users.some((u) => u.id !== user.id && u.publicHandle === candidate)) {
      candidate = `${base.slice(0, 27)}-${suffix++}`;
    }
    user.publicHandle = candidate;
  }

  // Seed multi-currency wallets
  const starterBalances: Array<{ currency: Currency; balance: number }> = [
    { currency: 'PKR', balance: 1845200.0 },
    { currency: 'USD', balance: 6420.5 },
    { currency: 'EUR', balance: 3150.0 },
    { currency: 'AED', balance: 12800.0 },
  ];
  for (const w of starterBalances) {
    db.wallets.push({
      userId: user.id,
      currency: w.currency,
      balance: w.balance,
      updatedAt: nowIso,
    });
  }

  // Seed starter transactions matching ZaynoorPay's ledger
  const starterTransactions = [
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'incoming' as const,
      title: 'Client Settlement (Shopify US)',
      recipientOrSender: 'Stripe Connect Payout',
      amount: 1450.0,
      currency: 'USD' as Currency,
      date: '2026-10-25 18:40',
      status: 'completed' as const,
      category: 'merchant' as const,
      rail: 'Global Settlement',
      fee: 0,
    },
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'outgoing' as const,
      title: 'Cloud Infrastructure Server Fee',
      recipientOrSender: 'Vercel Inc. Enterprise',
      amount: 20.0,
      currency: 'USD' as Currency,
      date: '2026-10-25 14:12',
      status: 'completed' as const,
      category: 'utilities' as const,
      rail: 'Virtual Card',
      fee: 0,
    },
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'incoming' as const,
      title: 'Raast Instant Transfer',
      recipientOrSender: 'Ahmed Raza - Allied Bank',
      amount: 85000.0,
      currency: 'PKR' as Currency,
      date: '2026-10-24 21:05',
      status: 'completed' as const,
      category: 'transfer' as const,
      rail: 'Raast',
      fee: 0,
    },
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'outgoing' as const,
      title: 'Vendor Payout - Mobile Topup API',
      recipientOrSender: 'Zaynoor Telecommunications',
      amount: 42000.0,
      currency: 'PKR' as Currency,
      date: '2026-10-24 11:30',
      status: 'completed' as const,
      category: 'merchant' as const,
      rail: 'Raast',
      fee: 0,
    },
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'incoming' as const,
      title: 'Dubai Consultancy Retainer',
      recipientOrSender: 'Al-Noor Technologies FZE',
      amount: 4500.0,
      currency: 'AED' as Currency,
      date: '2026-10-23 09:15',
      status: 'completed' as const,
      category: 'salary' as const,
      rail: 'SWIFT / IBAN',
      fee: 0,
    },
    {
      id: `TXN-${Math.floor(100000 + Math.random() * 899999)}`,
      type: 'outgoing' as const,
      title: 'Google Cloud Platform AI Tokens',
      recipientOrSender: 'Google Ireland Ltd',
      amount: 149.5,
      currency: 'EUR' as Currency,
      date: '2026-10-22 16:50',
      status: 'completed' as const,
      category: 'utilities' as const,
      rail: 'Virtual Card',
      fee: 0,
    },
  ];
  for (const txn of starterTransactions) {
    db.transactions.push({ ...txn, userId: user.id });
  }

  // Seed 1 virtual card with generated sandbox number encrypted at rest
  const randomMid1 = String(Math.floor(1000 + Math.random() * 8999));
  const randomMid2 = String(Math.floor(1000 + Math.random() * 8999));
  const last4 = String(Math.floor(1000 + Math.random() * 8999));
  const cardNumber = `4255 ${randomMid1} ${randomMid2} ${last4}`;
  const cvv = String(Math.floor(100 + Math.random() * 899));
  db.cards.push({
    id: `CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.id,
    label: 'Primary Business Card',
    cardholder: (user.businessName || user.name).toUpperCase().slice(0, 26),
    brand: 'Visa Corporate Infinite',
    last4,
    expiry: '09/29',
    numberEnc: encryptSensitiveValue(cardNumber),
    cvvEnc: encryptSensitiveValue(cvv),
    frozen: false,
    monthlyLimit: 250000,
    onlinePaymentsEnabled: true,
    internationalEnabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Seed fresh merchant API keys (secret stored hashed only!)
  const initialPublishableKey = `zp_live_pk_${crypto.randomBytes(12).toString('hex')}`;
  const initialSecretKey = `zp_live_sk_${crypto.randomBytes(18).toString('hex')}`;
  db.merchants.push({
    userId: user.id,
    publishableKey: initialPublishableKey,
    secretKeyHash: hashApiSecret(initialSecretKey),
    secretKeyPrefix: initialSecretKey.slice(0, 14),
    secretKeyLast4: initialSecretKey.slice(-4),
    mode: 'sandbox',
    webhookUrl: '',
    webhookEvents: ['payment.succeeded', 'payment.failed', 'transfer.completed'],
    updatedAt: nowIso,
  });

  // Seed 2 starter saved beneficiaries for quick transfers
  db.beneficiaries.push(
    {
      id: `BEN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: user.id,
      name: 'Ahmed Raza',
      handleOrAccount: '03001234567@raast',
      bankOrRail: 'Raast',
      defaultCurrency: 'PKR',
      note: 'Allied Bank supplier',
      createdAt: nowIso,
    },
    {
      id: `BEN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: user.id,
      name: 'Zaynoor Telecom API',
      handleOrAccount: 'PK36ZNOR0000001234567890',
      bankOrRail: 'SWIFT / IBAN',
      defaultCurrency: 'PKR',
      note: 'Mobile topup settlement',
      createdAt: nowIso,
    }
  );

  return { initialPublishableKey, initialSecretKey };
}

export function formatDbDate(date = new Date()): string {
  return date.toISOString().replace('T', ' ').substring(0, 16);
}

export function generateCardPayload(cardholder: string, label: string, monthlyLimit: number) {
  const mid1 = String(Math.floor(1000 + Math.random() * 8999));
  const mid2 = String(Math.floor(1000 + Math.random() * 8999));
  const last4 = String(Math.floor(1000 + Math.random() * 8999));
  const number = `4255 ${mid1} ${mid2} ${last4}`;
  const cvv = String(Math.floor(100 + Math.random() * 899));
  const futureYear = String((new Date().getFullYear() + 4) % 100).padStart(2, '0');
  const month = String(new Date().getMonth() + 1).padStart(2, '0');
  return {
    id: `CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    label,
    cardholder: cardholder.toUpperCase().slice(0, 26),
    brand: 'Visa Corporate Infinite',
    last4,
    expiry: `${month}/${futureYear}`,
    numberEnc: encryptSensitiveValue(number),
    cvvEnc: encryptSensitiveValue(cvv),
    frozen: false,
    monthlyLimit,
    onlinePaymentsEnabled: true,
    internationalEnabled: true,
  };
}

export interface BackupFileEnvelope {
  format: 'zaynoorpay-backup-v1';
  id: string;
  label: string;
  trigger: BackupMetaRecord['trigger'];
  createdAt: string;
  createdBy: string;
  checksum: string;
  data: Omit<DatabaseSchema, 'backups'>;
}

export function createBackupSnapshot(
  db: DatabaseSchema,
  options: {
    label: string;
    trigger: BackupMetaRecord['trigger'];
    createdBy: string;
  }
): BackupMetaRecord {
  ensureDirectories();
  const id = `bkp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const filename = `${id}.json`;
  const createdAt = new Date().toISOString();

  // Strip backup list itself from inside the snapshot to prevent recursive bloat
  const { backups: _ignoredBackups, ...dataWithoutBackups } = db;
  const serializedData = JSON.stringify(dataWithoutBackups);
  const checksum = computeChecksum(serializedData);

  const envelope: BackupFileEnvelope = {
    format: 'zaynoorpay-backup-v1',
    id,
    label: options.label.trim().slice(0, 80) || 'Backup Snapshot',
    trigger: options.trigger,
    createdAt,
    createdBy: options.createdBy,
    checksum,
    data: JSON.parse(serializedData) as Omit<DatabaseSchema, 'backups'>,
  };

  const fullPath = sanitizeBackupPath(filename);
  if (!fullPath) {
    throw new Error('Invalid backup target path');
  }
  const sizeBytes = atomicWriteJson(fullPath, envelope);

  const meta: BackupMetaRecord = {
    id,
    filename,
    label: envelope.label,
    trigger: options.trigger,
    createdAt,
    createdBy: options.createdBy,
    sizeBytes,
    checksum,
    counts: {
      users: db.users.length,
      transactions: db.transactions.length,
      paymentLinks: db.paymentLinks.length,
      cards: db.cards.length,
      checkoutSessions: db.checkoutSessions.length,
      beneficiaries: db.beneficiaries.length,
      webhookLogs: db.webhookLogs.length,
      auditLogs: db.auditLogs.length,
    },
  };

  db.backups.unshift(meta);
  db.backupSettings.lastBackupAt = createdAt;
  db.backupSettings.lastBackupId = id;

  // Enforce retention policy (keep newest maxBackups snapshots)
  pruneOldBackups(db);
  return meta;
}

function pruneOldBackups(db: DatabaseSchema): void {
  const max = Math.max(3, Math.min(100, db.backupSettings.maxBackups || 20));
  while (db.backups.length > max) {
    // Prefer pruning oldest auto/scheduled backup first; fallback to oldest entry
    let idxToRemove = -1;
    for (let i = db.backups.length - 1; i >= 0; i--) {
      if (db.backups[i].trigger === 'auto' || db.backups[i].trigger === 'scheduled') {
        idxToRemove = i;
        break;
      }
    }
    if (idxToRemove === -1) idxToRemove = db.backups.length - 1;
    const [removed] = db.backups.splice(idxToRemove, 1);
    if (removed) {
      const target = sanitizeBackupPath(removed.filename);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // Ignore file unlink errors
        }
      }
    }
  }
}

export function getBackupFilePath(db: DatabaseSchema, backupId: string): {
  meta: BackupMetaRecord;
  fullPath: string;
} | null {
  if (!SAFE_ID_REGEX.test(backupId)) return null;
  const meta = db.backups.find((b) => b.id === backupId);
  if (!meta) return null;
  const fullPath = sanitizeBackupPath(meta.filename);
  if (!fullPath || !fs.existsSync(fullPath)) return null;
  return { meta, fullPath };
}

export function verifyBackupSnapshot(
  db: DatabaseSchema,
  backupId: string
): { valid: boolean; reason?: string; expectedChecksum?: string; actualChecksum?: string } {
  const found = getBackupFilePath(db, backupId);
  if (!found) {
    return { valid: false, reason: 'Backup file not found on disk' };
  }
  try {
    const raw = fs.readFileSync(found.fullPath, 'utf8');
    const envelope = JSON.parse(raw) as BackupFileEnvelope;
    if (envelope.format !== 'zaynoorpay-backup-v1' || !envelope.data || !envelope.checksum) {
      return { valid: false, reason: 'Invalid backup envelope format' };
    }
    const actualChecksum = computeChecksum(JSON.stringify(envelope.data));
    if (actualChecksum !== envelope.checksum || actualChecksum !== found.meta.checksum) {
      return {
        valid: false,
        reason: 'SHA-256 checksum mismatch (file may be corrupted or modified)',
        expectedChecksum: found.meta.checksum,
        actualChecksum,
      };
    }
    return {
      valid: true,
      expectedChecksum: found.meta.checksum,
      actualChecksum,
    };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Unable to parse backup JSON' };
  }
}

export function applyBackupEnvelopeToDb(
  db: DatabaseSchema,
  envelope: BackupFileEnvelope,
  actorEmail: string
): BackupMetaRecord {
  if (!envelope || envelope.format !== 'zaynoorpay-backup-v1' || !envelope.data || !envelope.checksum) {
    throw new Error('Invalid ZaynoorPay backup file format');
  }
  const actualChecksum = computeChecksum(JSON.stringify(envelope.data));
  if (actualChecksum !== envelope.checksum) {
    throw new Error('Backup integrity check failed: SHA-256 checksum mismatch');
  }
  const incoming = envelope.data;
  if (!Array.isArray(incoming.users) || !Array.isArray(incoming.wallets) || !Array.isArray(incoming.transactions)) {
    throw new Error('Backup payload is missing required core collections');
  }

  // Safety backup before restoring
  const preRestore = createBackupSnapshot(db, {
    label: `Pre-Restore Safety Snapshot (before ${envelope.label.slice(0, 35)})`,
    trigger: 'pre-restore',
    createdBy: actorEmail,
  });

  // Preserve current backups metadata list so history of snapshots stays intact
  const currentBackups = [...db.backups];
  db.schemaVersion = incoming.schemaVersion || SCHEMA_VERSION;
  db.users = incoming.users;
  db.wallets = incoming.wallets;
  db.transactions = incoming.transactions;
  db.paymentLinks = Array.isArray(incoming.paymentLinks) ? incoming.paymentLinks : [];
  db.cards = Array.isArray(incoming.cards) ? incoming.cards : [];
  db.merchants = Array.isArray(incoming.merchants) ? incoming.merchants : [];
  db.checkoutSessions = Array.isArray(incoming.checkoutSessions) ? incoming.checkoutSessions : [];
  db.beneficiaries = Array.isArray(incoming.beneficiaries) ? incoming.beneficiaries : [];
  db.webhookLogs = Array.isArray(incoming.webhookLogs) ? incoming.webhookLogs : [];
  db.auditLogs = Array.isArray(incoming.auditLogs) ? incoming.auditLogs : [];
  if (incoming.backupSettings) {
    db.backupSettings = {
      ...db.backupSettings,
      ...incoming.backupSettings,
      lastBackupAt: preRestore.createdAt,
      lastBackupId: preRestore.id,
    };
  }
  db.backups = currentBackups;
  db.updatedAt = new Date().toISOString();

  appendAuditLog(db, {
    userId: 'system',
    userEmail: actorEmail,
    action: 'backup.restore',
    category: 'backup',
    summary: `Restored database from backup "${envelope.label}" (safety backup ${preRestore.id} created)`,
  });

  return preRestore;
}

export function deleteBackupSnapshot(db: DatabaseSchema, backupId: string): boolean {
  if (!SAFE_ID_REGEX.test(backupId)) return false;
  const idx = db.backups.findIndex((b) => b.id === backupId);
  if (idx === -1) return false;
  const [removed] = db.backups.splice(idx, 1);
  if (removed) {
    const target = sanitizeBackupPath(removed.filename);
    if (target && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
  return true;
}

export function getStorageStats(db: DatabaseSchema): {
  dbSizeBytes: number;
  totalBackupsSizeBytes: number;
  backupCount: number;
} {
  let dbSizeBytes = 0;
  try {
    if (fs.existsSync(DB_FILE)) dbSizeBytes = fs.statSync(DB_FILE).size;
  } catch {
    dbSizeBytes = 0;
  }
  const totalBackupsSizeBytes = db.backups.reduce((sum, b) => sum + (b.sizeBytes || 0), 0);
  return {
    dbSizeBytes,
    totalBackupsSizeBytes,
    backupCount: db.backups.length,
  };
}

export function startBackupScheduler(): void {
  if (schedulerTimer) clearInterval(schedulerTimer);
  // Check every 15 minutes whether a scheduled backup is due
  schedulerTimer = setInterval(() => {
    const db = getDb();
    if (!db.backupSettings.autoBackupEnabled || db.users.length === 0) return;
    const intervalMs = Math.max(1, db.backupSettings.intervalHours || 6) * 60 * 60 * 1000;
    const lastMs = db.backupSettings.lastBackupAt ? new Date(db.backupSettings.lastBackupAt).getTime() : 0;
    if (Date.now() - lastMs >= intervalMs) {
      void mutateDb((currentDb) => {
        const meta = createBackupSnapshot(currentDb, {
          label: `Scheduled Auto-Backup (${currentDb.backupSettings.intervalHours}h)`,
          trigger: 'scheduled',
          createdBy: 'system-scheduler',
        });
        appendAuditLog(currentDb, {
          userId: 'system',
          userEmail: 'system-scheduler',
          action: 'backup.scheduled',
          category: 'backup',
          summary: `Automated scheduled backup ${meta.id} created (${meta.sizeBytes} bytes)`,
        });
      });
    }
  }, 15 * 60 * 1000);
  schedulerTimer.unref?.();
}

export function sanitizeLanguage(lang: unknown): Language {
  return lang === 'en' ? 'en' : 'ur';
}

export function sanitizeCurrency(currency: unknown): Currency {
  if (currency === 'USD' || currency === 'EUR' || currency === 'AED' || currency === 'PKR') {
    return currency;
  }
  return 'PKR';
}
