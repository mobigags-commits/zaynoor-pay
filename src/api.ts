import type {
  AuditLogEntry,
  BackupListResponse,
  BackupRecord,
  BackupSettings,
  Beneficiary,
  CheckoutSession,
  Currency,
  Language,
  MerchantSettings,
  PaymentLink,
  RevealedCardDetails,
  Transaction,
  UserProfile,
  VirtualCard,
  WalletsResponse,
  WebhookDeliveryEntry,
} from './types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(path, {
    ...options,
    headers,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }
  return data as T;
}

export const api = {
  // Health
  health: () =>
    request<{
      ok: boolean;
      storageBytes: number;
      backupCount: number;
      sessionSecretConfigured: boolean;
    }>('/api/health'),

  // Auth & Profile
  authStatus: () => request<{ needsSetup: boolean; userCount: number }>('/api/auth/status'),
  register: (payload: {
    name: string;
    email: string;
    password: string;
    businessName: string;
    preferredLanguage: Language;
    preferredCurrency: Currency;
  }) =>
    request<{ token: string; user: UserProfile; initialSecretKey: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserProfile }>('/api/auth/me'),
  updateProfile: (
    payload: Partial<
      Pick<
        UserProfile,
        'name' | 'businessName' | 'raastId' | 'publicHandle' | 'hideBalance' | 'preferredLanguage' | 'preferredCurrency'
      >
    >
  ) =>
    request<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Wallets
  getWallets: () => request<WalletsResponse>('/api/wallets'),
  deposit: (payload: { amount: number; currency: Currency; source: string }) =>
    request<WalletsResponse & { transaction: Transaction }>('/api/wallets/deposit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  convertCurrency: (payload: { fromCurrency: Currency; toCurrency: Currency; amount: number }) =>
    request<WalletsResponse & { convertedAmount: number; reference: string }>('/api/wallets/convert', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Transactions
  getTransactions: (params?: { search?: string; category?: string; type?: string; currency?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.category) qs.set('category', params.category);
    if (params?.type) qs.set('type', params.type);
    if (params?.currency) qs.set('currency', params.currency);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return request<{ transactions: Transaction[]; total: number }>(`/api/transactions${q ? `?${q}` : ''}`);
  },
  sendMoney: (payload: { recipient: string; amount: number; currency: Currency; note: string; rail?: string }) =>
    request<WalletsResponse & { transaction: Transaction }>('/api/transactions/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  downloadTransactionsCsv: async () => {
    const headers: Record<string, string> = {};
    if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;
    const res = await fetch('/api/transactions/export/csv', { headers });
    if (!res.ok) throw new Error('Failed to export CSV');
    return res.blob();
  },

  // Beneficiaries
  getBeneficiaries: () => request<{ beneficiaries: Beneficiary[] }>('/api/beneficiaries'),
  createBeneficiary: (payload: {
    name: string;
    handleOrAccount: string;
    bankOrRail: string;
    defaultCurrency: Currency;
    note?: string;
  }) =>
    request<{ beneficiary: Beneficiary }>('/api/beneficiaries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteBeneficiary: (id: string) =>
    request<{ ok: boolean }>(`/api/beneficiaries/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Payment Links
  getPaymentLinks: () => request<{ paymentLinks: PaymentLink[] }>('/api/payment-links'),
  createPaymentLink: (payload: { amount: number; currency: Currency; description: string }) =>
    request<{ paymentLink: PaymentLink }>('/api/payment-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  payPaymentLink: (id: string, payerName: string) =>
    request<WalletsResponse & { paymentLink: PaymentLink; transaction: Transaction }>(
      `/api/payment-links/${encodeURIComponent(id)}/pay`,
      {
        method: 'POST',
        body: JSON.stringify({ payerName }),
      }
    ),
  togglePaymentLink: (id: string, status: 'active' | 'disabled') =>
    request<{ paymentLink: PaymentLink }>(`/api/payment-links/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  deletePaymentLink: (id: string) =>
    request<{ ok: boolean }>(`/api/payment-links/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Virtual Cards
  getCards: () => request<{ cards: VirtualCard[] }>('/api/cards'),
  createCard: (payload: { label: string; monthlyLimit: number }) =>
    request<{ card: VirtualCard }>('/api/cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revealCard: (id: string) =>
    request<{ details: RevealedCardDetails }>(`/api/cards/${encodeURIComponent(id)}/reveal`, {
      method: 'POST',
    }),
  updateCard: (
    id: string,
    payload: Partial<Pick<VirtualCard, 'frozen' | 'monthlyLimit' | 'onlinePaymentsEnabled' | 'internationalEnabled' | 'label'>>
  ) =>
    request<{ card: VirtualCard }>(`/api/cards/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCard: (id: string) =>
    request<{ ok: boolean }>(`/api/cards/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Merchant API
  getMerchantKeys: () => request<{ settings: MerchantSettings }>('/api/merchant/keys'),
  rotateMerchantKeys: () =>
    request<{ newSecretKey: string; settings: MerchantSettings }>('/api/merchant/keys/rotate', {
      method: 'POST',
    }),
  updateMerchantSettings: (payload: { webhookUrl?: string; mode?: 'sandbox' | 'live'; webhookEvents?: string[] }) =>
    request<{ settings: MerchantSettings }>('/api/merchant/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getCheckoutSessions: () => request<{ sessions: CheckoutSession[] }>('/api/merchant/sessions'),
  createCheckoutSession: (payload: { amount: number; currency: Currency; customerEmail: string; description: string }) =>
    request<{ session: CheckoutSession }>('/api/merchant/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  settleCheckoutSession: (id: string) =>
    request<WalletsResponse & { session: CheckoutSession; transaction: Transaction }>(
      `/api/merchant/sessions/${encodeURIComponent(id)}/settle`,
      { method: 'POST' }
    ),
  deleteCheckoutSession: (id: string) =>
    request<{ ok: boolean }>(`/api/merchant/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getWebhookLogs: () => request<{ logs: WebhookDeliveryEntry[] }>('/api/merchant/webhooks/logs'),
  testWebhook: (event = 'webhook.test') =>
    request<{ log: WebhookDeliveryEntry; error?: string }>('/api/merchant/webhooks/test', {
      method: 'POST',
      body: JSON.stringify({ event }),
    }),

  // Backups & Restore
  getBackups: () => request<BackupListResponse>('/api/backups'),
  createBackup: (label: string) =>
    request<{ backup: BackupRecord; storage: BackupListResponse['storage'] }>('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
  verifyBackup: (id: string) =>
    request<{ valid: boolean; reason?: string; expectedChecksum?: string; actualChecksum?: string }>(
      `/api/backups/${encodeURIComponent(id)}/verify`
    ),
  downloadBackupBlob: async (id: string) => {
    const headers: Record<string, string> = {};
    if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;
    const res = await fetch(`/api/backups/${encodeURIComponent(id)}/download`, { headers });
    if (!res.ok) throw new Error('Failed to download backup');
    return res.blob();
  },
  restoreBackup: (id: string) =>
    request<{ ok: boolean; restoredFrom: string; safetyBackup: BackupRecord }>(
      `/api/backups/${encodeURIComponent(id)}/restore`,
      { method: 'POST' }
    ),
  importBackup: (envelope: unknown) =>
    request<{ ok: boolean; safetyBackup: BackupRecord }>('/api/backups/import', {
      method: 'POST',
      body: JSON.stringify(envelope),
    }),
  updateBackupSettings: (payload: Partial<Pick<BackupSettings, 'autoBackupEnabled' | 'intervalHours' | 'maxBackups'>>) =>
    request<{ settings: BackupSettings }>('/api/backups/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackup: (id: string) =>
    request<{ ok: boolean }>(`/api/backups/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Audit Logs
  getAuditLogs: (limit = 60) => request<{ logs: AuditLogEntry[] }>(`/api/audit-logs?limit=${limit}`),

  // Public HTTPS Hosted Checkout & Payment Links
  getPublicCheckout: (kind: 'pay' | 'checkout', idOrSlug: string) =>
    request<{
      checkout: {
        kind: 'payment_link' | 'checkout_session';
        id: string;
        slug?: string;
        amount: number;
        currency: Currency;
        description: string;
        status: string;
        paymentMethods: string[];
        merchantName: string;
        url: string;
        createdAt: string;
        paidAt?: string;
        transactionId?: string;
      };
    }>(`/api/public/${kind}/${encodeURIComponent(idOrSlug)}`),
  completePublicCheckout: (
    kind: 'pay' | 'checkout',
    idOrSlug: string,
    payload: { payerName: string; method: string }
  ) =>
    request<{
      receipt: {
        transactionId: string;
        reference: string;
        amount: number;
        currency: Currency;
        description: string;
        method: string;
        payerName: string;
        paidAt: string;
      };
    }>(`/api/public/${kind}/${encodeURIComponent(idOrSlug)}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Public HTTPS Receipt & Pay-Me Links
  getPublicReceipt: (id: string) =>
    request<{
      receipt: {
        id: string;
        type: 'incoming' | 'outgoing' | 'conversion';
        title: string;
        amount: number;
        currency: Currency;
        date: string;
        status: string;
        category: string;
        rail: string;
        fee: number;
        reference: string;
        merchantName: string;
        receiptUrl: string;
      };
    }>(`/api/public/receipt/${encodeURIComponent(id)}`),
  getPublicPayMe: (handle: string) =>
    request<{
      profile: {
        handle: string;
        name: string;
        businessName: string;
        raastId: string;
        currencies: Currency[];
        url: string;
      };
    }>(`/api/public/me/${encodeURIComponent(handle)}`),
  submitPublicPayMe: (
    handle: string,
    payload: { amount: number; currency: Currency; payerName: string; note: string; method: string }
  ) =>
    request<{
      receipt: {
        transactionId: string;
        reference: string;
        amount: number;
        currency: Currency;
        description: string;
        method: string;
        payerName: string;
        merchantName: string;
        paidAt: string;
        receiptUrl: string;
      };
    }>(`/api/public/me/${encodeURIComponent(handle)}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Public HTTPS API v1 discovery
  v1Health: () =>
    request<{
      ok: boolean;
      apiVersion: string;
      protocol: string;
      baseUrl: string;
      openApiSpec: string;
      sitemap: string;
      robots: string;
      authentication: string;
      endpoints: Array<{ method: string; path: string; auth: string }>;
    }>('/api/v1/health'),
};
