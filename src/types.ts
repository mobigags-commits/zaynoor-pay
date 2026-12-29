export type Currency = 'PKR' | 'USD' | 'EUR' | 'AED';
export type Tab =
  | 'overview'
  | 'send'
  | 'cards'
  | 'merchant'
  | 'transactions'
  | 'backups'
  | 'settings'
  | 'vercel-guide';
export type Language = 'en' | 'ur';
export type UserRole = 'admin' | 'user';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  businessName: string;
  raastId: string;
  preferredLanguage: Language;
  preferredCurrency: Currency;
  hideBalance?: boolean;
  publicHandle?: string;
  payMeUrl?: string;
  createdAt: string;
}

export interface WalletInfo {
  currency: Currency;
  symbol: string;
  balance: number;
  rateToPKR: number;
}

export interface WalletMetrics {
  processedVolumePKR: number;
  incomingTotalPKR: number;
  outgoingTotalPKR: number;
  totalTransactions: number;
  completedTransactions: number;
  successRate: number;
}

export interface WalletsResponse {
  wallets: Record<Currency, WalletInfo>;
  metrics: WalletMetrics;
}

export interface Transaction {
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

export interface PaymentLink {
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

export interface VirtualCard {
  id: string;
  userId: string;
  label: string;
  cardholder: string;
  brand: string;
  last4: string;
  maskedNumber: string;
  expiry: string;
  frozen: boolean;
  monthlyLimit: number;
  onlinePaymentsEnabled: boolean;
  internationalEnabled: boolean;
  createdAt: string;
}

export interface RevealedCardDetails {
  id: string;
  number: string;
  cvv: string;
  expiry: string;
  cardholder: string;
}

export interface MerchantSettings {
  userId: string;
  publishableKey: string;
  secretKeyPrefix: string;
  secretKeyLast4: string;
  mode: 'sandbox' | 'live';
  webhookUrl: string;
  webhookEvents: string[];
  updatedAt: string;
}

export interface CheckoutSession {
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

export interface BackupRecord {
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

export interface BackupSettings {
  autoBackupEnabled: boolean;
  intervalHours: number;
  maxBackups: number;
  lastBackupAt: string | null;
  lastBackupId: string | null;
}

export interface BackupListResponse {
  backups: BackupRecord[];
  settings: BackupSettings;
  storage: {
    dbSizeBytes: number;
    totalBackupsSizeBytes: number;
    backupCount: number;
  };
}

export interface Beneficiary {
  id: string;
  userId: string;
  name: string;
  handleOrAccount: string;
  bankOrRail: string;
  defaultCurrency: Currency;
  note?: string;
  createdAt: string;
}

export interface WebhookDeliveryEntry {
  id: string;
  userId: string;
  event: string;
  targetUrl: string;
  status: 'delivered' | 'failed';
  httpStatus?: number;
  payloadSummary: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  userEmail: string;
  action: string;
  category: 'auth' | 'wallet' | 'transfer' | 'card' | 'merchant' | 'backup' | 'system';
  summary: string;
  createdAt: string;
}
