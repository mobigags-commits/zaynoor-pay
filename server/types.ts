export type Currency = 'PKR' | 'USD' | 'EUR' | 'AED';
export type Language = 'en' | 'ur';
export type UserRole = 'admin' | 'user';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  businessName: string;
  raastId: string;
  preferredLanguage: Language;
  preferredCurrency: Currency;
  hideBalance?: boolean;
  publicHandle?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletRecord {
  userId: string;
  currency: Currency;
  balance: number;
  updatedAt: string;
}

export interface TransactionRecord {
  id: string;
  userId: string;
  type: 'incoming' | 'outgoing';
  title: string;
  recipientOrSender: string;
  amount: number;
  currency: Currency;
  date: string;
  status: 'completed' | 'pending' | 'escrow';
  category: 'transfer' | 'merchant' | 'salary' | 'utilities';
  rail?: string;
  fee?: number;
  reference?: string;
}

export interface PaymentLinkRecord {
  id: string;
  userId: string;
  slug: string;
  url: string;
  amount: number;
  currency: Currency;
  description: string;
  status: 'active' | 'paid' | 'disabled';
  qrPayload: string;
  createdAt: string;
  paidAt?: string;
  transactionId?: string;
}

export interface CardRecord {
  id: string;
  userId: string;
  label: string;
  cardholder: string;
  brand: string;
  last4: string;
  expiry: string;
  numberEnc: string;
  cvvEnc: string;
  frozen: boolean;
  monthlyLimit: number;
  onlinePaymentsEnabled: boolean;
  internationalEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantRecord {
  userId: string;
  publishableKey: string;
  secretKeyHash: string;
  secretKeyPrefix: string;
  secretKeyLast4: string;
  mode: 'sandbox' | 'live';
  webhookUrl: string;
  webhookEvents: string[];
  updatedAt: string;
}

export interface CheckoutSessionRecord {
  id: string;
  userId: string;
  amount: number;
  currency: Currency;
  customerEmail: string;
  description: string;
  paymentMethods: string[];
  status: 'open' | 'paid' | 'expired';
  checkoutUrl: string;
  createdAt: string;
  settledAt?: string;
  transactionId?: string;
}

export interface BeneficiaryRecord {
  id: string;
  userId: string;
  name: string;
  handleOrAccount: string;
  bankOrRail: string;
  defaultCurrency: Currency;
  note?: string;
  createdAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  userId: string;
  event: string;
  targetUrl: string;
  status: 'delivered' | 'failed';
  httpStatus?: number;
  payloadSummary: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  userEmail: string;
  action: string;
  category: 'auth' | 'wallet' | 'transfer' | 'card' | 'merchant' | 'backup' | 'system';
  summary: string;
  createdAt: string;
}

export interface BackupSettingsRecord {
  autoBackupEnabled: boolean;
  intervalHours: number;
  maxBackups: number;
  lastBackupAt: string | null;
  lastBackupId: string | null;
}

export interface BackupMetaRecord {
  id: string;
  filename: string;
  label: string;
  trigger: 'manual' | 'auto' | 'pre-restore' | 'scheduled';
  createdAt: string;
  createdBy: string;
  sizeBytes: number;
  checksum: string;
  counts: {
    users: number;
    transactions: number;
    paymentLinks: number;
    cards: number;
    checkoutSessions: number;
    beneficiaries?: number;
    webhookLogs?: number;
    auditLogs: number;
  };
}

export interface DatabaseSchema {
  schemaVersion: number;
  updatedAt: string;
  users: UserRecord[];
  wallets: WalletRecord[];
  transactions: TransactionRecord[];
  paymentLinks: PaymentLinkRecord[];
  cards: CardRecord[];
  merchants: MerchantRecord[];
  checkoutSessions: CheckoutSessionRecord[];
  beneficiaries: BeneficiaryRecord[];
  webhookLogs: WebhookDeliveryRecord[];
  auditLogs: AuditLogRecord[];
  backupSettings: BackupSettingsRecord;
  backups: BackupMetaRecord[];
}

export const CURRENCY_META: Record<Currency, { symbol: string; rateToPKR: number }> = {
  PKR: { symbol: 'Rs.', rateToPKR: 1 },
  USD: { symbol: '$', rateToPKR: 280.5 },
  EUR: { symbol: '€', rateToPKR: 304.2 },
  AED: { symbol: 'AED', rateToPKR: 76.4 },
};
