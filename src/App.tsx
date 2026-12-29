import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Send,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  TrendingUp,
  History,
  Copy,
  Code2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  ChevronRight,
  Globe,
  AlertCircle,
  FileCheck2,
  Terminal,
  Share2,
  Database,
  LogOut,
  Plus,
  Download,
  Trash2,
  ArrowLeftRight,
  KeyRound,
  Webhook,
  Play,
  Pause,
  X,
  ExternalLink,
  Settings,
  Users,
} from 'lucide-react';
import { api, setAuthToken } from './api';
import { AuthGate } from './components/AuthGate';
import { BackupTab } from './components/BackupTab';
import { HttpsApiDirectory } from './components/HttpsApiDirectory';
import { PublicCheckout } from './components/PublicCheckout';
import { PublicPayMe } from './components/PublicPayMe';
import { PublicReceipt } from './components/PublicReceipt';
import { QrMatrix } from './components/QrMatrix';
import { SettingsTab } from './components/SettingsTab';
import type {
  AuditLogEntry,
  BackupListResponse,
  Beneficiary,
  CheckoutSession,
  Currency,
  Language,
  MerchantSettings,
  PaymentLink,
  RevealedCardDetails,
  Tab,
  Transaction,
  UserProfile,
  VirtualCard,
  WalletsResponse,
  WebhookDeliveryEntry,
} from './types';

const DEFAULT_WALLETS: WalletsResponse = {
  wallets: {
    PKR: { currency: 'PKR', symbol: 'Rs.', balance: 0, rateToPKR: 1 },
    USD: { currency: 'USD', symbol: '$', balance: 0, rateToPKR: 280.5 },
    EUR: { currency: 'EUR', symbol: '€', balance: 0, rateToPKR: 304.2 },
    AED: { currency: 'AED', symbol: 'AED', balance: 0, rateToPKR: 76.4 },
  },
  metrics: {
    processedVolumePKR: 0,
    incomingTotalPKR: 0,
    outgoingTotalPKR: 0,
    totalTransactions: 0,
    completedTransactions: 0,
    successRate: 100,
  },
};

const VALID_TABS: Tab[] = ['overview', 'send', 'cards', 'merchant', 'transactions', 'backups', 'settings', 'vercel-guide'];
const WEBHOOK_EVENT_OPTIONS = [
  'payment.succeeded',
  'payment.failed',
  'transfer.completed',
  'card.frozen',
];

type PublicRoute = { kind: 'pay' | 'checkout' | 'receipt' | 'me'; id: string };

function detectPublicRoute(): PublicRoute | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname;
  const payMatch = path.match(/^\/pay\/([a-zA-Z0-9_-]+)\/?$/);
  if (payMatch) return { kind: 'pay', id: payMatch[1] };
  const checkoutMatch = path.match(/^\/checkout\/([a-zA-Z0-9_-]+)\/?$/);
  if (checkoutMatch) return { kind: 'checkout', id: checkoutMatch[1] };
  const receiptMatch = path.match(/^\/receipt\/([a-zA-Z0-9_-]+)\/?$/);
  if (receiptMatch) return { kind: 'receipt', id: receiptMatch[1] };
  const meMatch = path.match(/^\/me\/([a-zA-Z0-9_-]+)\/?$/);
  if (meMatch) return { kind: 'me', id: meMatch[1] };
  const params = new URLSearchParams(window.location.search);
  const payParam = params.get('pay');
  if (payParam && /^[a-zA-Z0-9_-]+$/.test(payParam)) return { kind: 'pay', id: payParam };
  const sessionParam = params.get('session');
  if (sessionParam && /^[a-zA-Z0-9_-]+$/.test(sessionParam)) return { kind: 'checkout', id: sessionParam };
  const receiptParam = params.get('receipt');
  if (receiptParam && /^[a-zA-Z0-9_-]+$/.test(receiptParam)) return { kind: 'receipt', id: receiptParam };
  const meParam = params.get('me');
  if (meParam && /^[a-zA-Z0-9_-]+$/.test(meParam)) return { kind: 'me', id: meParam };
  return null;
}

function detectInitialTab(): Tab {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('tab') as Tab | null;
  return param && VALID_TABS.includes(param) ? param : 'overview';
}

export default function App() {
  // Public hosted routes (/pay/:slug, /checkout/:id, /receipt/:id, /me/:handle)
  const [publicRoute, setPublicRoute] = useState<PublicRoute | null>(() => detectPublicRoute());

  // Boot & Auth state
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);

  // Navigation & UI state
  const [lang, setLang] = useState<Language>('ur');
  const [activeTab, setActiveTabState] = useState<Tab>(() => detectInitialTab());
  const [activeCurrency, setActiveCurrency] = useState<Currency>('PKR');
  const [showBalance, setShowBalance] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [globalToast, setGlobalToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const setActiveTab = useCallback((tab: Tab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined' && !window.location.pathname.match(/^\/(pay|checkout|receipt|me)\//)) {
      const url = new URL(window.location.href);
      if (tab === 'overview') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    }
  }, []);

  // Live Backend Data
  const [walletsData, setWalletsData] = useState<WalletsResponse>(DEFAULT_WALLETS);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [paymentLinks, setPaymentLinks] = useState<PaymentLink[]>([]);
  const [cards, setCards] = useState<VirtualCard[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [revealedCard, setRevealedCard] = useState<RevealedCardDetails | null>(null);
  const [merchantSettings, setMerchantSettings] = useState<MerchantSettings | null>(null);
  const [checkoutSessions, setCheckoutSessions] = useState<CheckoutSession[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookDeliveryEntry[]>([]);
  const [backupData, setBackupData] = useState<BackupListResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Transactions Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [selectedReceipt, setSelectedReceipt] = useState<Transaction | null>(null);

  // Send Money Form
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [sendRail, setSendRail] = useState('Raast');
  const [isProcessingSend, setIsProcessingSend] = useState(false);
  const [sendSuccessReceipt, setSendSuccessReceipt] = useState<Transaction | null>(null);

  // Deposit & FX Convert Modals
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [depositAmount, setDepositAmount] = useState('50000');
  const [depositSource, setDepositSource] = useState('Bank Transfer / Raast Top-Up');
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [convertFrom, setConvertFrom] = useState<Currency>('USD');
  const [convertTo, setConvertTo] = useState<Currency>('PKR');
  const [convertAmount, setConvertAmount] = useState('100');
  const [walletBusy, setWalletBusy] = useState(false);

  // Payment Link Form
  const [linkAmount, setLinkAmount] = useState('5000');
  const [linkDesc, setLinkDesc] = useState('Payment for E-Commerce Order #8821');
  const [linkBusy, setLinkBusy] = useState(false);

  // Saved Beneficiaries Form
  const [showAddBenForm, setShowAddBenForm] = useState(false);
  const [newBenName, setNewBenName] = useState('');
  const [newBenHandle, setNewBenHandle] = useState('');
  const [newBenRail, setNewBenRail] = useState('Raast');

  // Cards Controls
  const [newCardLabel, setNewCardLabel] = useState('');
  const [showNewCardForm, setShowNewCardForm] = useState(false);
  const [cardLabelDraft, setCardLabelDraft] = useState('');
  const [cardLimitDraft, setCardLimitDraft] = useState(250000);
  const [cardBusy, setCardBusy] = useState(false);

  // Merchant Form
  const [webhookInput, setWebhookInput] = useState('');
  const [webhookTestBusy, setWebhookTestBusy] = useState(false);
  const [sessionAmount, setSessionAmount] = useState('45000');
  const [sessionEmail, setSessionEmail] = useState('buyer@example.com');
  const [sessionDesc, setSessionDesc] = useState('API Checkout Order');
  const [merchantBusy, setMerchantBusy] = useState(false);

  const balances = walletsData.wallets;
  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? cards[0] ?? null;

  const toast = useCallback((type: 'ok' | 'err', text: string) => {
    setGlobalToast({ type, text });
    setTimeout(() => setGlobalToast(null), 4500);
  }, []);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // Boot check: see if first-run admin setup is needed
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await api.authStatus();
        if (active) setNeedsSetup(status.needsSetup);
      } catch {
        // Keep booting false so user can retry
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadBackupsAndLogs = useCallback(async (currentUser: UserProfile) => {
    try {
      const logsRes = await api.getAuditLogs(80);
      setAuditLogs(logsRes.logs);
      if (currentUser.role === 'admin') {
        const bkpRes = await api.getBackups();
        setBackupData(bkpRes);
      } else {
        setBackupData(null);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const loadTransactions = useCallback(
    async (opts?: { search?: string; category?: string; type?: string }) => {
      const res = await api.getTransactions({
        search: opts?.search ?? searchQuery,
        category: opts?.category ?? filterCategory,
        type: opts?.type ?? filterType,
        limit: 150,
      });
      setTransactions(res.transactions);
    },
    [searchQuery, filterCategory, filterType]
  );

  const loadAllWorkspaceData = useCallback(
    async (currentUser: UserProfile) => {
      try {
        const [wRes, tRes, bRes, plRes, cRes, mRes, sRes, whRes] = await Promise.all([
          api.getWallets(),
          api.getTransactions({ limit: 150 }),
          api.getBeneficiaries(),
          api.getPaymentLinks(),
          api.getCards(),
          api.getMerchantKeys(),
          api.getCheckoutSessions(),
          api.getWebhookLogs(),
        ]);
        setWalletsData(wRes);
        setTransactions(tRes.transactions);
        setBeneficiaries(bRes.beneficiaries);
        setPaymentLinks(plRes.paymentLinks);
        setCards(cRes.cards);
        setSelectedCardId((prev) =>
          prev && cRes.cards.some((c) => c.id === prev) ? prev : cRes.cards[0]?.id ?? null
        );
        if (cRes.cards[0]) {
          setCardLimitDraft(cRes.cards[0].monthlyLimit);
          setCardLabelDraft(cRes.cards[0].label);
        }
        setMerchantSettings(mRes.settings);
        setWebhookInput(mRes.settings.webhookUrl);
        setCheckoutSessions(sRes.sessions);
        setWebhookLogs(whRes.logs);
        await loadBackupsAndLogs(currentUser);
      } catch (err) {
        toast('err', err instanceof Error ? err.message : 'Failed to load backend data');
      }
    },
    [loadBackupsAndLogs, toast]
  );

  useEffect(() => {
    if (!selectedCard) return;
    setCardLimitDraft(selectedCard.monthlyLimit);
    setCardLabelDraft(selectedCard.label);
    setRevealedCard(null);
  }, [selectedCard?.id]);

  // Live filtered transactions fetch
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void loadTransactions();
    }, 180);
    return () => clearTimeout(timer);
  }, [user, searchQuery, filterCategory, filterType, loadTransactions]);

  const handleAuthenticated = async (token: string, profile: UserProfile, initialSecret?: string) => {
    setAuthToken(token);
    setUser(profile);
    setNeedsSetup(false);
    setLang(profile.preferredLanguage);
    setActiveCurrency(profile.preferredCurrency);
    setShowBalance(!profile.hideBalance);
    if (initialSecret) {
      setOneTimeSecret(initialSecret);
    }
    await loadAllWorkspaceData(profile);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore logout network error
    }
    setAuthToken(null);
    setUser(null);
    setRevealedCard(null);
    setOneTimeSecret(null);
    const status = await api.authStatus().catch(() => ({ needsSetup: false }));
    setNeedsSetup(status.needsSetup);
  };

  const handleToggleLang = async () => {
    const next: Language = lang === 'ur' ? 'en' : 'ur';
    setLang(next);
    if (user) {
      try {
        const res = await api.updateProfile({ preferredLanguage: next });
        setUser(res.user);
      } catch {
        // Keep UI preference
      }
    }
  };

  const handleSelectCurrency = async (curr: Currency) => {
    setActiveCurrency(curr);
    if (user && user.preferredCurrency !== curr) {
      try {
        const res = await api.updateProfile({ preferredCurrency: curr });
        setUser(res.user);
      } catch {
        // Non-fatal
      }
    }
  };

  const handleToggleBalanceVisibility = async () => {
    const nextShow = !showBalance;
    setShowBalance(nextShow);
    if (user) {
      try {
        const res = await api.updateProfile({ hideBalance: !nextShow });
        setUser(res.user);
      } catch {
        // Non-fatal
      }
    }
  };

  const handleSendMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendRecipient.trim() || !sendAmount || isNaN(Number(sendAmount))) return;
    setIsProcessingSend(true);
    try {
      const res = await api.sendMoney({
        recipient: sendRecipient.trim(),
        amount: parseFloat(sendAmount),
        currency: activeCurrency,
        note: sendNote.trim(),
        rail: sendRail,
      });
      setWalletsData({ wallets: res.wallets, metrics: res.metrics });
      setSendSuccessReceipt(res.transaction);
      setSendRecipient('');
      setSendAmount('');
      setSendNote('');
      await loadTransactions();
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'رقم کامیابی سے منتقل ہو گئی' : 'Transfer completed & saved');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setIsProcessingSend(false);
    }
  };

  const handleCreateBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBenName.trim() || !newBenHandle.trim()) return;
    try {
      const res = await api.createBeneficiary({
        name: newBenName.trim(),
        handleOrAccount: newBenHandle.trim(),
        bankOrRail: newBenRail,
        defaultCurrency: activeCurrency,
      });
      setBeneficiaries((prev) => [res.beneficiary, ...prev]);
      setNewBenName('');
      setNewBenHandle('');
      setShowAddBenForm(false);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'وصول کنندہ محفوظ ہو گیا' : 'Beneficiary saved');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to save beneficiary');
    }
  };

  const handleDeleteBeneficiary = async (id: string) => {
    try {
      await api.deleteBeneficiary(id);
      setBeneficiaries((prev) => prev.filter((b) => b.id !== id));
      if (user) void loadBackupsAndLogs(user);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to delete beneficiary');
    }
  };

  const handlePickBeneficiary = (b: Beneficiary) => {
    setSendRecipient(b.handleOrAccount);
    setSendRail(b.bankOrRail);
    setActiveCurrency(b.defaultCurrency);
    if (!sendNote) setSendNote(`Transfer to ${b.name}`);
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletBusy(true);
    try {
      const res = await api.deposit({
        amount: Number(depositAmount),
        currency: activeCurrency,
        source: depositSource.trim() || 'Bank Transfer',
      });
      setWalletsData({ wallets: res.wallets, metrics: res.metrics });
      setShowDepositModal(false);
      await loadTransactions();
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? `${depositAmount} ${activeCurrency} والٹ میں شامل کر دیے گئے` : `Added ${depositAmount} ${activeCurrency}`);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Deposit failed');
    } finally {
      setWalletBusy(false);
    }
  };

  const handleConvertCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletBusy(true);
    try {
      const res = await api.convertCurrency({
        fromCurrency: convertFrom,
        toCurrency: convertTo,
        amount: Number(convertAmount),
      });
      setWalletsData({ wallets: res.wallets, metrics: res.metrics });
      setShowConvertModal(false);
      await loadTransactions();
      if (user) void loadBackupsAndLogs(user);
      toast(
        'ok',
        lang === 'ur'
          ? `تبادلہ مکمل: ${convertAmount} ${convertFrom} → ${res.convertedAmount} ${convertTo}`
          : `Converted ${convertAmount} ${convertFrom} → ${res.convertedAmount} ${convertTo}`
      );
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'FX conversion failed');
    } finally {
      setWalletBusy(false);
    }
  };

  const handleCreatePaymentLink = async () => {
    if (!linkAmount || Number(linkAmount) <= 0) return;
    setLinkBusy(true);
    try {
      const res = await api.createPaymentLink({
        amount: Number(linkAmount),
        currency: activeCurrency,
        description: linkDesc.trim() || 'Payment Invoice',
      });
      setPaymentLinks((prev) => [res.paymentLink, ...prev]);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'نیا پیمنٹ لنک بن کر محفوظ ہو گیا' : 'Payment link created & persisted');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to create link');
    } finally {
      setLinkBusy(false);
    }
  };

  const handlePayLink = async (id: string) => {
    try {
      const res = await api.payPaymentLink(id, 'Customer Checkout');
      setPaymentLinks((prev) => prev.map((l) => (l.id === id ? res.paymentLink : l)));
      setWalletsData({ wallets: res.wallets, metrics: res.metrics });
      await loadTransactions();
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'ادائیگی وصول کر لی گئی اور والٹ اپ ڈیٹ ہو گیا' : 'Payment link settled & wallet credited');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Settlement failed');
    }
  };

  const handleToggleLink = async (link: PaymentLink) => {
    const next = link.status === 'active' ? 'disabled' : 'active';
    try {
      const res = await api.togglePaymentLink(link.id, next);
      setPaymentLinks((prev) => prev.map((l) => (l.id === link.id ? res.paymentLink : l)));
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to update link');
    }
  };

  const handleDeleteLink = async (id: string) => {
    try {
      await api.deletePaymentLink(id);
      setPaymentLinks((prev) => prev.filter((l) => l.id !== id));
      if (user) void loadBackupsAndLogs(user);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setCardBusy(true);
    try {
      const res = await api.createCard({
        label: newCardLabel.trim() || 'Virtual Card',
        monthlyLimit: 250000,
      });
      setCards((prev) => [res.card, ...prev]);
      setSelectedCardId(res.card.id);
      setNewCardLabel('');
      setShowNewCardForm(false);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'نیا ورچوئل کارڈ جاری ہو گیا' : 'New virtual card issued');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Card creation failed');
    } finally {
      setCardBusy(false);
    }
  };

  const handleToggleFreezeCard = async () => {
    if (!selectedCard) return;
    setCardBusy(true);
    try {
      const res = await api.updateCard(selectedCard.id, { frozen: !selectedCard.frozen });
      setCards((prev) => prev.map((c) => (c.id === selectedCard.id ? res.card : c)));
      if (user) void loadBackupsAndLogs(user);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to update card');
    } finally {
      setCardBusy(false);
    }
  };

  const handleRevealCard = async () => {
    if (!selectedCard) return;
    if (revealedCard && revealedCard.id === selectedCard.id) {
      setRevealedCard(null);
      return;
    }
    setCardBusy(true);
    try {
      const res = await api.revealCard(selectedCard.id);
      setRevealedCard(res.details);
      if (user) void loadBackupsAndLogs(user);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Unable to reveal card details');
    } finally {
      setCardBusy(false);
    }
  };

  const handleSaveCardLimit = async () => {
    if (!selectedCard) return;
    setCardBusy(true);
    try {
      const res = await api.updateCard(selectedCard.id, { monthlyLimit: cardLimitDraft });
      setCards((prev) => prev.map((c) => (c.id === selectedCard.id ? res.card : c)));
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'کارڈ کی حد محفوظ ہو گئی' : 'Spending limit saved');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to save limit');
    } finally {
      setCardBusy(false);
    }
  };

  const handleSaveCardLabel = async () => {
    if (!selectedCard || cardLabelDraft.trim().length < 2) return;
    setCardBusy(true);
    try {
      const res = await api.updateCard(selectedCard.id, { label: cardLabelDraft.trim() });
      setCards((prev) => prev.map((c) => (c.id === selectedCard.id ? res.card : c)));
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'کارڈ کا نام تبدیل ہو گیا' : 'Card label updated');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to rename card');
    } finally {
      setCardBusy(false);
    }
  };

  const handleToggleCardFlag = async (field: 'onlinePaymentsEnabled' | 'internationalEnabled') => {
    if (!selectedCard) return;
    try {
      const res = await api.updateCard(selectedCard.id, { [field]: !selectedCard[field] });
      setCards((prev) => prev.map((c) => (c.id === selectedCard.id ? res.card : c)));
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to update card option');
    }
  };

  const handleDeleteCard = async () => {
    if (!selectedCard) return;
    setCardBusy(true);
    try {
      await api.deleteCard(selectedCard.id);
      const remaining = cards.filter((c) => c.id !== selectedCard.id);
      setCards(remaining);
      setSelectedCardId(remaining[0]?.id ?? null);
      setRevealedCard(null);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'ورچوئل کارڈ حذف کر دیا گیا' : 'Card removed');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to remove card');
    } finally {
      setCardBusy(false);
    }
  };

  const handleRotateKeys = async () => {
    setMerchantBusy(true);
    try {
      const res = await api.rotateMerchantKeys();
      setMerchantSettings(res.settings);
      setOneTimeSecret(res.newSecretKey);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'نئی API کیز بن گئیں اور خودکار بیک اپ محفوظ ہوا' : 'API keys rotated (auto-backup created)');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Key rotation failed');
    } finally {
      setMerchantBusy(false);
    }
  };

  const handleSaveMerchantSettings = async (
    modeOverride?: 'sandbox' | 'live',
    eventsOverride?: string[]
  ) => {
    setMerchantBusy(true);
    try {
      const res = await api.updateMerchantSettings({
        webhookUrl: webhookInput.trim(),
        mode: modeOverride ?? merchantSettings?.mode ?? 'sandbox',
        webhookEvents: eventsOverride ?? merchantSettings?.webhookEvents,
      });
      setMerchantSettings(res.settings);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'مرچنٹ سیٹنگز محفوظ ہو گئیں' : 'Merchant settings saved');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Failed to save merchant settings');
    } finally {
      setMerchantBusy(false);
    }
  };

  const handleToggleWebhookEvent = async (ev: string) => {
    const current = merchantSettings?.webhookEvents ?? [];
    const next = current.includes(ev) ? current.filter((x) => x !== ev) : [...current, ev];
    await handleSaveMerchantSettings(undefined, next);
  };

  const handleTestWebhook = async () => {
    setWebhookTestBusy(true);
    try {
      const res = await api.testWebhook('webhook.test');
      setWebhookLogs((prev) => [res.log, ...prev]);
      if (user) void loadBackupsAndLogs(user);
      if (res.log.status === 'delivered') {
        toast('ok', `Webhook test delivered (HTTP ${res.log.httpStatus})`);
      } else {
        toast('err', res.error || 'Webhook endpoint did not return 2xx');
      }
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Webhook test failed');
    } finally {
      setWebhookTestBusy(false);
    }
  };

  const handleCreateCheckoutSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setMerchantBusy(true);
    try {
      const res = await api.createCheckoutSession({
        amount: Number(sessionAmount),
        currency: activeCurrency,
        customerEmail: sessionEmail.trim(),
        description: sessionDesc.trim(),
      });
      setCheckoutSessions((prev) => [res.session, ...prev]);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'چیک آؤٹ سیشن بن گیا' : 'Checkout session created');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Session creation failed');
    } finally {
      setMerchantBusy(false);
    }
  };

  const handleSettleSession = async (id: string) => {
    try {
      const res = await api.settleCheckoutSession(id);
      setCheckoutSessions((prev) => prev.map((s) => (s.id === id ? res.session : s)));
      setWalletsData({ wallets: res.wallets, metrics: res.metrics });
      await loadTransactions();
      const whRes = await api.getWebhookLogs().catch(() => null);
      if (whRes) setWebhookLogs(whRes.logs);
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'سیشن سیٹل ہو گیا اور رقم والٹ میں جمع ہو گئی' : 'Session settled & credited to wallet');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Settlement failed');
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await api.deleteCheckoutSession(id);
      setCheckoutSessions((prev) => prev.filter((s) => s.id !== id));
      if (user) void loadBackupsAndLogs(user);
      toast('ok', lang === 'ur' ? 'چیک آؤٹ سیشن حذف کر دیا گیا' : 'Checkout session deleted');
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleExportCsv = async () => {
    try {
      const blob = await api.downloadTransactionsCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zaynoorpay-transactions.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast('err', err instanceof Error ? err.message : 'CSV export failed');
    }
  };

  const openPublicLink = (kind: PublicRoute['kind'], id: string) => {
    window.history.pushState({}, '', `/${kind}/${encodeURIComponent(id)}`);
    setPublicRoute({ kind, id });
  };

  const exitPublicRoute = () => {
    window.history.pushState({}, '', '/');
    setPublicRoute(null);
    if (user) void loadAllWorkspaceData(user);
  };

  if (publicRoute) {
    if (publicRoute.kind === 'receipt') {
      return <PublicReceipt receiptId={publicRoute.id} onExit={exitPublicRoute} />;
    }
    if (publicRoute.kind === 'me') {
      return (
        <PublicPayMe
          handle={publicRoute.id}
          onExit={exitPublicRoute}
          onViewReceipt={(txnId) => openPublicLink('receipt', txnId)}
        />
      );
    }
    return (
      <PublicCheckout
        kind={publicRoute.kind}
        targetId={publicRoute.id}
        lang={lang}
        onExit={exitPublicRoute}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center gap-3 text-sm">
        <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
        <span>Initializing ZaynoorPay Backend...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        needsSetup={needsSetup}
        lang={lang}
        onToggleLang={() => setLang(lang === 'ur' ? 'en' : 'ur')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const latestLink = paymentLinks[0];
  const cardParts =
    revealedCard && selectedCard && revealedCard.id === selectedCard.id
      ? revealedCard.number.split(' ')
      : ['••••', '••••', '••••', selectedCard?.last4 || '0000'];

  const navItems: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: lang === 'ur' ? 'ڈیش بورڈ' : 'Overview', icon: Wallet },
    { id: 'send', label: lang === 'ur' ? 'رقم بھیجیں / وصولیں' : 'Send & Request', icon: ArrowUpRight },
    { id: 'cards', label: lang === 'ur' ? 'ورچوئل کارڈز' : 'Cards', icon: CreditCard },
    { id: 'merchant', label: lang === 'ur' ? 'مرچنٹ و APIs' : 'Merchant & APIs', icon: Code2 },
    { id: 'transactions', label: lang === 'ur' ? 'لین دین کی ہسٹری' : 'Transactions', icon: History },
    { id: 'backups', label: lang === 'ur' ? 'بیک اپ و آڈٹ' : 'Backups', icon: Database },
    { id: 'settings', label: lang === 'ur' ? 'سیٹنگز' : 'Settings', icon: Settings },
    { id: 'vercel-guide', label: lang === 'ur' ? 'ورسل اسٹیٹس' : 'Vercel Status', icon: FileCheck2 },
  ];

  return (
    <div
      className={`min-h-screen bg-slate-950 text-slate-100 flex flex-col ${lang === 'ur' ? 'font-urdu' : ''}`}
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
    >
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-indigo-950 border-b border-emerald-500/20 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-400">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="font-medium">
            {lang === 'ur'
              ? 'زینور پے فل اسٹیک بیک اینڈ فعال • آٹو بیک اپ محفوظ'
              : 'ZaynoorPay Live Backend Active • Auto-Backup Enabled'}
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {user.role === 'admin' && (
            <button
              onClick={() => setActiveTab('backups')}
              className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition text-[11px] font-mono"
            >
              <Database className="w-3 h-3 text-emerald-400" />
              <span>{backupData?.storage.backupCount ?? 0} Backups</span>
            </button>
          )}
          <span className="hidden sm:inline text-slate-400 font-mono text-[11px]">{user.email}</span>
          <button
            onClick={handleToggleLang}
            className="flex items-center gap-1 text-slate-300 hover:text-white px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700 transition"
          >
            <Globe className="w-3.5 h-3.5 text-indigo-400" />
            <span>{lang === 'ur' ? 'English' : 'اردو'}</span>
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1 text-rose-300 hover:text-rose-200 px-2 py-0.5 rounded bg-rose-950/50 border border-rose-500/30 transition"
          >
            <LogOut className="w-3 h-3" />
            <span>{lang === 'ur' ? 'لاگ آؤٹ' : 'Logout'}</span>
          </button>
        </div>
      </div>

      {/* Global Toast */}
      {globalToast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm">
          <div
            className={`px-4 py-3 rounded-xl border shadow-2xl text-xs flex items-center gap-2 ${
              globalToast.type === 'ok'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/95 border-rose-500/50 text-rose-200'
            }`}
          >
            {globalToast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{globalToast.text}</span>
          </div>
        </div>
      )}

      {/* One-Time API Secret Reveal Banner */}
      {oneTimeSecret && (
        <div className="bg-amber-950/50 border-b border-amber-500/40 px-4 py-3 text-xs">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-200">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {lang === 'ur'
                  ? 'آپ کی خفیہ API کی صرف ایک بار دکھائی جا رہی ہے۔ اسے محفوظ جگہ پر کاپی کر لیں:'
                  : 'Copy your new Merchant Secret Key now — it is hashed on the server and will not be shown again:'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <code className="px-2.5 py-1 rounded bg-slate-950 border border-amber-500/30 text-amber-300 font-mono text-[11px]">
                {oneTimeSecret}
              </code>
              <button
                onClick={() => copyToClipboard(oneTimeSecret, 'one-time-sk')}
                className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-bold"
              >
                {copiedId === 'one-time-sk' ? 'Copied' : 'Copy'}
              </button>
              <button
                onClick={() => setOneTimeSecret(null)}
                className="p-1 text-amber-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Header */}
      <header className="sticky top-0 z-40 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80 px-4 lg:px-8 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20 text-slate-950 font-black text-xl tracking-tighter">
            ZP
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-white">
                {lang === 'ur' ? 'زینور پے' : 'ZaynoorPay'}
              </h1>
              <span className="text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold">
                {user.role === 'admin' ? 'ADMIN OS' : 'WALLET'}
              </span>
            </div>
            <p className="text-xs text-slate-400 hidden sm:block">
              {user.businessName} • {user.raastId}
            </p>
          </div>
        </div>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-semibold shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-slate-950' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Currency Switcher */}
        <div className="flex bg-slate-900 rounded-lg p-0.5 border border-slate-800 text-xs">
          {(['PKR', 'USD', 'EUR', 'AED'] as Currency[]).map((curr) => (
            <button
              key={curr}
              onClick={() => void handleSelectCurrency(curr)}
              className={`px-2 py-1 rounded-md transition font-mono ${
                activeCurrency === curr
                  ? 'bg-slate-800 text-emerald-400 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {curr}
            </button>
          ))}
        </div>
      </header>

      {/* Mobile Nav */}
      <div className="lg:hidden flex overflow-x-auto gap-1 p-2 bg-slate-900/90 border-b border-slate-800">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition ${
                isActive ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 bg-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-8 animate-fadeIn">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Primary Balance Card */}
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900/90 to-emerald-950/40 border border-emerald-500/30 p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2 text-slate-400 text-xs font-medium">
                    <Wallet className="w-4 h-4 text-emerald-400" />
                    <span>{lang === 'ur' ? 'دستیاب رقم (کل بیلنس)' : 'Total Available Balance'}</span>
                  </div>
                  <button
                    onClick={() => void handleToggleBalanceVisibility()}
                    className="text-slate-400 hover:text-slate-200 transition p-1"
                  >
                    {showBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="space-y-1 mb-6">
                  <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-mono">
                    {showBalance ? (
                      <>
                        <span className="text-emerald-400 mr-2">{balances[activeCurrency].symbol}</span>
                        {balances[activeCurrency].balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </>
                    ) : (
                      '••••••••••••'
                    )}
                  </div>
                  <div className="text-xs text-slate-400 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <TrendingUp className="w-3.5 h-3.5" /> {walletsData.metrics.successRate}%
                    </span>
                    <span>{lang === 'ur' ? 'کامیاب ٹرانزیکشنز کی شرح' : 'settled transaction rate'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-4 border-t border-slate-800">
                  <button
                    onClick={() => setActiveTab('send')}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-xs"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{lang === 'ur' ? 'رقم بھیجیں' : 'Send'}</span>
                  </button>
                  <button
                    onClick={() => setShowDepositModal(true)}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-medium text-xs border border-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{lang === 'ur' ? 'رقم جمع کریں' : 'Add Funds'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setConvertFrom(activeCurrency);
                      setConvertTo(activeCurrency === 'PKR' ? 'USD' : 'PKR');
                      setShowConvertModal(true);
                    }}
                    className="col-span-2 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 font-medium text-xs border border-indigo-500/30"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>{lang === 'ur' ? 'کرنسی تبادلہ (FX Swap)' : 'Convert Currency (FX Swap)'}</span>
                  </button>
                </div>
              </div>

              {/* Processed Volume */}
              <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                    <span>{lang === 'ur' ? 'کل پراسیس شدہ حجم (لائیو ڈیٹا بیس)' : 'Total Processed Volume (Live DB)'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 font-mono text-[11px] border border-indigo-500/20">
                      Persisted
                    </span>
                  </div>
                  <div className="text-2xl font-bold font-mono text-white mb-2">
                    ₨ {walletsData.metrics.processedVolumePKR.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <p className="text-xs text-slate-400">
                    {lang === 'ur'
                      ? `آمد: ₨ ${walletsData.metrics.incomingTotalPKR.toLocaleString()} • اخراج: ₨ ${walletsData.metrics.outgoingTotalPKR.toLocaleString()}`
                      : `Inflow: Rs.${walletsData.metrics.incomingTotalPKR.toLocaleString()} • Outflow: Rs.${walletsData.metrics.outgoingTotalPKR.toLocaleString()}`}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-6 pt-4 border-t border-slate-800/80 text-center">
                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">{lang === 'ur' ? 'کل ٹرانزیکشنز' : 'Total Txns'}</div>
                    <div className="text-sm font-bold text-emerald-400 font-mono">{walletsData.metrics.totalTransactions}</div>
                  </div>
                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">{lang === 'ur' ? 'پیمنٹ لنکس' : 'Pay Links'}</div>
                    <div className="text-sm font-bold text-indigo-400 font-mono">{paymentLinks.length}</div>
                  </div>
                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">{lang === 'ur' ? 'فعال کارڈز' : 'Cards'}</div>
                    <div className="text-sm font-bold text-slate-200 font-mono">{cards.length}</div>
                  </div>
                </div>
              </div>

              {/* Backup Health Card */}
              <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950/30 border border-indigo-500/30 p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-indigo-400" />
                      {lang === 'ur' ? 'بیک اپ اور ریکوری سسٹم' : 'Backup & Recovery Engine'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[11px] font-bold border border-emerald-500/30 font-mono">
                      ACTIVE
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white mb-2">
                    {lang === 'ur'
                      ? 'SHA-256 تصدیق شدہ خودکار بیک اپ'
                      : 'SHA-256 Verified Snapshots'}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {lang === 'ur'
                      ? 'ہر تبدیلی سرور ڈیٹا بیس میں محفوظ ہوتی ہے، اور آپ کسی بھی وقت JSON بیک اپ ڈاؤن لوڈ یا بحال (Restore) کر سکتے ہیں۔'
                      : 'Every record persists atomically on disk with automated scheduled backups, checksum verification, export, and one-click restore.'}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-xs text-slate-400 font-mono">
                    {backupData ? `${backupData.storage.backupCount} snapshots` : `${auditLogs.length} audit events`}
                  </span>
                  <button
                    onClick={() => setActiveTab('backups')}
                    className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                  >
                    <span>{lang === 'ur' ? 'بیک اپ پینل کھولیں' : 'Manage Backups'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Multi-Currency Breakdown */}
            <div className="rounded-2xl bg-slate-900/50 border border-slate-800 p-6">
              <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                <Globe className="w-4 h-4 text-teal-400" />
                <span>{lang === 'ur' ? 'ملٹی کرنسی والٹ بیلنس' : 'Multi-Currency Wallet Balances'}</span>
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {(['PKR', 'USD', 'EUR', 'AED'] as Currency[]).map((c) => (
                  <div
                    key={c}
                    onClick={() => void handleSelectCurrency(c)}
                    className={`cursor-pointer p-4 rounded-xl border transition ${
                      activeCurrency === c
                        ? 'bg-slate-800/90 border-emerald-500/50 shadow-md shadow-emerald-500/10'
                        : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="font-bold text-white font-mono">{c}</span>
                      <span className="text-[10px] text-slate-500">
                        {c === 'PKR' ? 'Base' : `1 ${c} = ${balances[c].rateToPKR} PKR`}
                      </span>
                    </div>
                    <div className="text-lg font-bold font-mono text-emerald-400">
                      {balances[c].symbol} {balances[c].balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Activity */}
            <div className="rounded-2xl bg-slate-900/50 border border-slate-800 p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  <span>{lang === 'ur' ? 'حالیہ ادائیگیاں اور ٹرانزیکشنز' : 'Recent Payment Activity'}</span>
                </h3>
                <button
                  onClick={() => setActiveTab('transactions')}
                  className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium"
                >
                  <span>{lang === 'ur' ? 'تمام دیکھیں' : 'View All'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-3 font-medium">{lang === 'ur' ? 'تفصیل' : 'Description'}</th>
                      <th className="pb-3 font-medium">{lang === 'ur' ? 'فریق' : 'Counterparty'}</th>
                      <th className="pb-3 font-medium">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
                      <th className="pb-3 font-medium">{lang === 'ur' ? 'حیثیت' : 'Status'}</th>
                      <th className="pb-3 font-medium text-right">{lang === 'ur' ? 'رقم' : 'Amount'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {transactions.slice(0, 5).map((txn) => (
                      <tr
                        key={txn.id}
                        onClick={() => setSelectedReceipt(txn)}
                        className="hover:bg-slate-800/30 transition cursor-pointer"
                      >
                        <td className="py-3 font-sans font-medium text-white flex items-center gap-2">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                              txn.type === 'incoming'
                                ? 'bg-emerald-500/10 text-emerald-400'
                                : 'bg-rose-500/10 text-rose-400'
                            }`}
                          >
                            {txn.type === 'incoming' ? (
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div>
                            <div>{txn.title}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{txn.id}</div>
                          </div>
                        </td>
                        <td className="py-3 font-sans text-slate-300">{txn.recipientOrSender}</td>
                        <td className="py-3 text-slate-400 text-[11px]">{txn.date}</td>
                        <td className="py-3">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-sans">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            {txn.status}
                          </span>
                        </td>
                        <td
                          className={`py-3 text-right font-bold text-sm ${
                            txn.type === 'incoming' ? 'text-emerald-400' : 'text-slate-200'
                          }`}
                        >
                          {txn.type === 'incoming' ? '+' : '-'} {balances[txn.currency].symbol} {txn.amount.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: SEND & REQUEST */}
        {activeTab === 'send' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fadeIn">
            {/* Send Money */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 sm:p-8">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {lang === 'ur' ? 'فوری رقم منتقل کریں (Raast / انٹرنیشنل)' : 'Instant Money Transfer'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {lang === 'ur'
                      ? `دستیاب بیلنس: ${balances[activeCurrency].symbol} ${balances[activeCurrency].balance.toLocaleString()}`
                      : `Available: ${balances[activeCurrency].symbol} ${balances[activeCurrency].balance.toLocaleString()}`}
                  </p>
                </div>
              </div>

              {sendSuccessReceipt && (
                <div className="mb-6 p-4 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 text-xs space-y-2">
                  <div className="flex items-center justify-between font-bold text-sm text-emerald-400">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      {lang === 'ur' ? 'رقم منتقل ہو گئی!' : 'Transfer Completed!'}
                    </span>
                    <span className="font-mono">{sendSuccessReceipt.id}</span>
                  </div>
                  <p>
                    {sendSuccessReceipt.amount} {sendSuccessReceipt.currency} → {sendSuccessReceipt.recipientOrSender}
                  </p>
                  <button
                    onClick={() => setSendSuccessReceipt(null)}
                    className="text-[11px] underline text-emerald-400 font-semibold"
                  >
                    {lang === 'ur' ? 'بند کریں' : 'Dismiss'}
                  </button>
                </div>
              )}

              <form onSubmit={handleSendMoney} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {lang === 'ur' ? 'وصول کنندہ (Raast ID / IBAN / موبائل)' : 'Recipient (Raast ID, IBAN, Phone or Email)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={sendRecipient}
                    onChange={(e) => setSendRecipient(e.target.value)}
                    placeholder="e.g., 03001234567 or PK88BAHL00..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {lang === 'ur' ? 'رقم' : 'Amount'}
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {lang === 'ur' ? 'کرنسی' : 'Currency'}
                    </label>
                    <select
                      value={activeCurrency}
                      onChange={(e) => setActiveCurrency(e.target.value as Currency)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-3 text-sm text-white font-mono"
                    >
                      <option value="PKR">PKR</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="AED">AED</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {lang === 'ur' ? 'ادائیگی چینل' : 'Payment Rail'}
                    </label>
                    <select
                      value={sendRail}
                      onChange={(e) => setSendRail(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white"
                    >
                      <option value="Raast">Raast Instant</option>
                      <option value="IBAN / 1Link">IBAN / 1Link</option>
                      <option value="Zaynoor Tag">Zaynoor Tag</option>
                      <option value="SWIFT">SWIFT Global</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {lang === 'ur' ? 'نوٹ / تفصیل' : 'Purpose / Note'}
                    </label>
                    <input
                      type="text"
                      value={sendNote}
                      onChange={(e) => setSendNote(e.target.value)}
                      placeholder={lang === 'ur' ? 'اختیاری' : 'Optional'}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isProcessingSend}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-sm hover:opacity-95 transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessingSend ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{lang === 'ur' ? 'ابھی رقم منتقل کریں' : 'Confirm & Send Instantly'}</span>
                </button>
              </form>

              {/* Saved Beneficiaries Quick Picker */}
              <div className="mt-6 pt-5 border-t border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{lang === 'ur' ? 'محفوظ شدہ وصول کنندگان' : 'Saved Beneficiaries'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddBenForm(!showAddBenForm)}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{lang === 'ur' ? 'نیا شامل کریں' : 'Add Contact'}</span>
                  </button>
                </div>

                {showAddBenForm && (
                  <form onSubmit={handleCreateBeneficiary} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={newBenName}
                        onChange={(e) => setNewBenName(e.target.value)}
                        placeholder={lang === 'ur' ? 'نام' : 'Name'}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        required
                        value={newBenHandle}
                        onChange={(e) => setNewBenHandle(e.target.value)}
                        placeholder="Raast ID / IBAN"
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                    <div className="flex gap-2">
                      <select
                        value={newBenRail}
                        onChange={(e) => setNewBenRail(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="Raast">Raast</option>
                        <option value="IBAN / 1Link">IBAN / 1Link</option>
                        <option value="Zaynoor Tag">Zaynoor Tag</option>
                        <option value="SWIFT">SWIFT</option>
                      </select>
                      <button
                        type="submit"
                        className="flex-1 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs"
                      >
                        {lang === 'ur' ? 'محفوظ کریں' : 'Save Contact'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {beneficiaries.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 transition text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => handlePickBeneficiary(b)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-semibold text-white truncate">{b.name}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {b.handleOrAccount} • {b.bankOrRail} ({b.defaultCurrency})
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBeneficiary(b.id)}
                        className="p-1 rounded bg-slate-900 text-rose-400 hover:bg-rose-950/50"
                        title="Remove contact"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {beneficiaries.length === 0 && (
                    <div className="text-[11px] text-slate-500 text-center py-2">
                      {lang === 'ur' ? 'کوئی محفوظ وصول کنندہ موجود نہیں۔' : 'No saved contacts yet.'}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Payment Links & Dynamic QR */}
            <div className="space-y-6">
              <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                    <Share2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white">
                      {lang === 'ur' ? 'ادائیگی کے لنکس (Persisted)' : 'Payment Links'}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {lang === 'ur' ? 'ہر لنک سرور ڈیٹا بیس میں محفوظ ہے' : 'Create, share, settle, pause, or remove links'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min="1"
                    value={linkAmount}
                    onChange={(e) => setLinkAmount(e.target.value)}
                    placeholder="Amount"
                    className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                  <input
                    type="text"
                    value={linkDesc}
                    onChange={(e) => setLinkDesc(e.target.value)}
                    placeholder="Description"
                    className="col-span-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <button
                  onClick={handleCreatePaymentLink}
                  disabled={linkBusy}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {linkBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{lang === 'ur' ? 'نیا ادائیگی لنک بنائیں' : 'Generate Checkout Link'}</span>
                </button>

                <div className="space-y-2 max-h-56 overflow-y-auto pt-2">
                  {paymentLinks.map((pl) => (
                    <div
                      key={pl.id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{pl.description}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {pl.id} • {pl.currency} {pl.amount.toLocaleString()}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                            pl.status === 'paid'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : pl.status === 'disabled'
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-indigo-500/20 text-indigo-300'
                          }`}
                        >
                          {pl.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          onClick={() => openPublicLink('pay', pl.slug)}
                          className="px-2 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 text-[10px] flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          {lang === 'ur' ? 'لنک کھولیں' : 'Open'}
                        </button>
                        <button
                          onClick={() => copyToClipboard(pl.url, pl.id)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedId === pl.id ? 'Copied' : 'Copy'}
                        </button>
                        {pl.status === 'active' && (
                          <button
                            onClick={() => handlePayLink(pl.id)}
                            className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {lang === 'ur' ? 'وصولی مکمل' : 'Settle Pay'}
                          </button>
                        )}
                        {pl.status !== 'paid' && (
                          <button
                            onClick={() => handleToggleLink(pl)}
                            className="p-1 rounded bg-slate-800 text-amber-300"
                            title="Toggle active/disabled"
                          >
                            {pl.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteLink(pl.id)}
                          className="p-1 rounded bg-slate-800 text-rose-400"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {paymentLinks.length === 0 && (
                    <div className="text-center text-xs text-slate-500 py-4">
                      {lang === 'ur' ? 'ابھی کوئی ادائیگی لنک موجود نہیں۔' : 'No payment links created yet.'}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-emerald-950/20 border border-slate-800 p-5 flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-emerald-400" />
                    <span>{lang === 'ur' ? 'زینور ڈائنامک کیو آر کوڈ' : 'Dynamic Merchant QR'}</span>
                  </h4>
                  <p className="text-xs text-slate-400 truncate font-mono">
                    {latestLink ? latestLink.qrPayload : `raast://${user.raastId}`}
                  </p>
                </div>
                <QrMatrix value={latestLink ? latestLink.qrPayload : `raast://${user.raastId}`} size={72} />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: VIRTUAL CARDS */}
        {activeTab === 'cards' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {cards.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCardId(c.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono border transition ${
                      selectedCard?.id === c.id
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-bold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {c.label} •••• {c.last4}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setShowNewCardForm(!showNewCardForm)}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'نیا کارڈ جاری کریں' : 'Issue New Card'}</span>
              </button>
            </div>

            {showNewCardForm && (
              <form
                onSubmit={handleCreateCard}
                className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-3"
              >
                <input
                  type="text"
                  required
                  value={newCardLabel}
                  onChange={(e) => setNewCardLabel(e.target.value)}
                  placeholder={lang === 'ur' ? 'کارڈ کا نام (مثال: ایڈز کارڈ)' : 'Card label (e.g., Ads Spend Card)'}
                  className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={cardBusy}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs"
                >
                  {lang === 'ur' ? 'جاری کریں' : 'Create'}
                </button>
              </form>
            )}

            {selectedCard ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
                <div className="space-y-4">
                  <div
                    className={`relative w-full aspect-[1.586/1] rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-2xl transition-all duration-300 border ${
                      selectedCard.frozen
                        ? 'bg-slate-900/90 border-slate-700 opacity-60 grayscale'
                        : 'bg-gradient-to-tr from-slate-950 via-slate-900 to-emerald-900/60 border-emerald-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-emerald-500 text-slate-950 font-black text-sm flex items-center justify-center">
                          ZP
                        </div>
                        <span className="font-bold text-white text-base">{selectedCard.label}</span>
                      </div>
                      <span className="font-mono text-xs uppercase px-2.5 py-1 rounded-md bg-white/10 text-emerald-300">
                        {selectedCard.brand}
                      </span>
                    </div>

                    <div className="w-11 h-8 rounded-md bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 border border-amber-300/60" />

                    <div className="space-y-4">
                      <div className="font-mono text-lg sm:text-xl font-bold tracking-widest text-slate-100 flex items-center justify-between">
                        {cardParts.map((part, idx) => (
                          <span key={idx}>{part}</span>
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-300">
                        <div>
                          <div className="text-[9px] uppercase text-slate-400 font-mono">Cardholder</div>
                          <div className="font-semibold uppercase text-white">{selectedCard.cardholder}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-slate-400 font-mono">Expires</div>
                          <div className="font-mono font-semibold text-white">{selectedCard.expiry}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-slate-400 font-mono">CVV</div>
                          <div className="font-mono font-semibold text-emerald-400">
                            {revealedCard && revealedCard.id === selectedCard.id ? revealedCard.cvv : '•••'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                    <span className="text-slate-400 font-mono">{selectedCard.id}</span>
                    <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                      <ShieldCheck className="w-4 h-4" /> AES-256-GCM Encrypted Vault
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">
                      {lang === 'ur' ? 'کارڈ سیکیورٹی کنٹرولز' : 'Card Security Controls'}
                    </h3>
                    <button
                      onClick={handleDeleteCard}
                      disabled={cardBusy}
                      className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ur' ? 'حذف' : 'Remove'}</span>
                    </button>
                  </div>

                  {/* Inline Card Rename */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={cardLabelDraft}
                      onChange={(e) => setCardLabelDraft(e.target.value)}
                      placeholder={lang === 'ur' ? 'کارڈ کا نیا نام' : 'Rename card label'}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCardLabel}
                      disabled={cardBusy}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white"
                    >
                      {lang === 'ur' ? 'نام محفوظ کریں' : 'Rename'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="flex items-center gap-3">
                      {selectedCard.frozen ? (
                        <Lock className="w-4 h-4 text-rose-400" />
                      ) : (
                        <Unlock className="w-4 h-4 text-emerald-400" />
                      )}
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {lang === 'ur' ? 'کارڈ منجمد کریں' : 'Freeze Card'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {selectedCard.frozen ? 'Frozen on server' : 'Active on server'}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={handleToggleFreezeCard}
                      disabled={cardBusy}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                        selectedCard.frozen
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {selectedCard.frozen ? 'Unfreeze' : 'Freeze'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="flex items-center gap-3">
                      <Eye className="w-4 h-4 text-emerald-400" />
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {lang === 'ur' ? 'مکمل نمبر و CVV دکھائیں' : 'Reveal PAN & CVV'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {lang === 'ur' ? 'آڈٹ لاگ میں ریکارڈ ہوتا ہے' : 'Logged securely in audit trail'}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={handleRevealCard}
                      disabled={cardBusy}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                    >
                      {revealedCard?.id === selectedCard.id ? 'Hide' : 'Reveal'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => handleToggleCardFlag('onlinePaymentsEnabled')}
                      className={`p-3 rounded-xl border text-xs font-medium text-left transition ${
                        selectedCard.onlinePaymentsEnabled
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      Online Payments: {selectedCard.onlinePaymentsEnabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      onClick={() => handleToggleCardFlag('internationalEnabled')}
                      className={`p-3 rounded-xl border text-xs font-medium text-left transition ${
                        selectedCard.internationalEnabled
                          ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      International: {selectedCard.internationalEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{lang === 'ur' ? 'ماہانہ خرچ کی حد' : 'Monthly Spend Limit'}</span>
                      <span className="font-mono font-bold text-emerald-400">₨ {cardLimitDraft.toLocaleString()}</span>
                    </div>
                    <input
                      type="range"
                      min="10000"
                      max="1000000"
                      step="10000"
                      value={cardLimitDraft}
                      onChange={(e) => setCardLimitDraft(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                    <button
                      onClick={handleSaveCardLimit}
                      disabled={cardBusy}
                      className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                    >
                      {lang === 'ur' ? 'حد محفوظ کریں' : 'Save Spending Limit'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-10 text-center rounded-2xl bg-slate-900/50 border border-slate-800 text-sm text-slate-400">
                {lang === 'ur' ? 'کوئی ورچوئل کارڈ موجود نہیں ہے۔ نیا کارڈ جاری کریں۔' : 'No virtual cards yet. Issue your first card above.'}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: MERCHANT & APIS */}
        {activeTab === 'merchant' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white flex items-center gap-2">
                    <Code2 className="w-5 h-5 text-emerald-400" />
                    <span>{lang === 'ur' ? 'مرچنٹ گیٹ وے، API کیز و ویب ہکس' : 'Merchant Gateway, Keys & Webhooks'}</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {lang === 'ur'
                      ? 'سیکرٹ کیز سرور پر ہیش کر کے محفوظ کی جاتی ہیں'
                      : 'Secret keys are SHA-256 hashed on the server and shown once on rotation'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      handleSaveMerchantSettings(merchantSettings?.mode === 'live' ? 'sandbox' : 'live')
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono border ${
                      merchantSettings?.mode === 'live'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    Mode: {merchantSettings?.mode?.toUpperCase() || 'SANDBOX'}
                  </button>
                  <button
                    onClick={handleRotateKeys}
                    disabled={merchantBusy}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${merchantBusy ? 'animate-spin' : ''}`} />
                    <span>{lang === 'ur' ? 'کیز تبدیل کریں' : 'Rotate Keys'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="text-xs text-slate-400">Publishable Key (Client-side)</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={merchantSettings?.publishableKey || ''}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 font-mono"
                    />
                    <button
                      onClick={() => copyToClipboard(merchantSettings?.publishableKey || '', 'pk')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-mono"
                    >
                      {copiedId === 'pk' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="text-xs text-slate-400">Secret Key (Hashed on Server)</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={
                        merchantSettings
                          ? `${merchantSettings.secretKeyPrefix}••••••••${merchantSettings.secretKeyLast4}`
                          : ''
                      }
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-400 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-white flex items-center gap-2">
                    <Webhook className="w-4 h-4 text-cyan-400" />
                    <span>{lang === 'ur' ? 'ویب ہک اینڈ پوائنٹ (Webhook URL)' : 'Webhook Endpoint URL'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestWebhook}
                    disabled={webhookTestBusy}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[11px] font-semibold disabled:opacity-50"
                  >
                    {webhookTestBusy ? 'Sending Ping...' : lang === 'ur' ? 'ٹیسٹ پنگ بھیجیں' : 'Send Test Ping'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="url"
                    value={webhookInput}
                    onChange={(e) => setWebhookInput(e.target.value)}
                    placeholder="https://yourwebsite.com/api/zaynoor-webhook"
                    className="flex-1 min-w-[220px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <button
                    onClick={() => handleSaveMerchantSettings()}
                    disabled={merchantBusy}
                    className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs"
                  >
                    {lang === 'ur' ? 'محفوظ کریں' : 'Save Webhook'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-3 pt-1">
                  {WEBHOOK_EVENT_OPTIONS.map((ev) => {
                    const checked = merchantSettings?.webhookEvents?.includes(ev) ?? false;
                    return (
                      <label key={ev} className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => void handleToggleWebhookEvent(ev)}
                          className="accent-emerald-500"
                        />
                        <span>{ev}</span>
                      </label>
                    );
                  })}
                </div>
                {webhookLogs.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1 max-h-28 overflow-y-auto">
                    <div className="text-[10px] font-mono text-slate-400">Recent Webhook Deliveries</div>
                    {webhookLogs.slice(0, 6).map((log) => (
                      <div key={log.id} className="flex items-center justify-between gap-2 text-[10px] font-mono py-1 px-2 rounded bg-slate-900/70">
                        <span className="truncate text-slate-300">{log.event} • {log.payloadSummary}</span>
                        <span className={log.status === 'delivered' ? 'text-emerald-400 shrink-0' : 'text-rose-400 shrink-0'}>
                          {log.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Checkout Session Builder */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
                <form
                  onSubmit={handleCreateCheckoutSession}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
                >
                  <div className="text-xs font-bold text-white">
                    {lang === 'ur' ? 'لائیو چیک آؤٹ سیشن ٹیسٹ کریں' : 'Create Live Checkout Session'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="1"
                      required
                      value={sessionAmount}
                      onChange={(e) => setSessionAmount(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                    />
                    <input
                      type="email"
                      required
                      value={sessionEmail}
                      onChange={(e) => setSessionEmail(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                    />
                  </div>
                  <input
                    type="text"
                    value={sessionDesc}
                    onChange={(e) => setSessionDesc(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={merchantBusy}
                    className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                  >
                    {lang === 'ur' ? 'سیشن بنائیں' : 'Create Session'}
                  </button>

                  <div className="space-y-2 max-h-40 overflow-y-auto pt-2">
                    {checkoutSessions.map((s) => (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0 font-mono">
                          <div className="text-white truncate">{s.id}</div>
                          <div className="text-slate-400">
                            {s.currency} {s.amount.toLocaleString()} • {s.status}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openPublicLink('checkout', s.id)}
                            className="px-2 py-1 rounded bg-indigo-500/20 text-indigo-300 font-semibold inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-2.5 h-2.5" /> Open
                          </button>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(s.checkoutUrl, s.id)}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-200 font-semibold"
                          >
                            {copiedId === s.id ? 'Copied' : 'Copy'}
                          </button>
                          {s.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => handleSettleSession(s.id)}
                              className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 font-semibold"
                            >
                              Settle
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteSession(s.id)}
                            className="p-1 rounded bg-slate-800 text-rose-400 hover:bg-rose-950/50"
                            title="Delete session"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </form>

                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <div className="bg-slate-900 px-4 py-2 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono">zaynoor-checkout.js</span>
                    <span className="text-[10px] uppercase font-mono text-emerald-400">HTTPS REST API v1</span>
                  </div>
                  <pre className="p-4 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
{`// Create a hosted HTTPS Checkout Session using Merchant Secret Key
const res = await fetch('${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/checkout/sessions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': process.env.ZAYNOOR_SECRET_KEY,
  },
  body: JSON.stringify({
    amount: ${sessionAmount || 45000},
    currency: '${activeCurrency}',
    customerEmail: '${sessionEmail}',
    description: '${sessionDesc}',
  }),
});`}
                  </pre>
                </div>
              </div>
            </div>

            <HttpsApiDirectory lang={lang} publicHandle={user.publicHandle} />
          </div>
        )}

        {/* TAB 5: TRANSACTIONS */}
        {activeTab === 'transactions' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <History className="w-5 h-5 text-emerald-400" />
                  <span>{lang === 'ur' ? 'مکمل لین دین کا لیجر' : 'Transaction Ledger'}</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {lang === 'ur'
                    ? 'سرور سے تلاش، فلٹر، رسیدیں اور CSV ایکسپورٹ'
                    : 'Server-side search, filters, receipts, and CSV export'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder={lang === 'ur' ? 'تلاش کریں...' : 'Search ID or name...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white w-48 font-mono"
                  />
                </div>
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="all">{lang === 'ur' ? 'تمام زمرے' : 'All Categories'}</option>
                  <option value="transfer">Transfer</option>
                  <option value="merchant">Merchant</option>
                  <option value="salary">Salary</option>
                  <option value="utilities">Utilities</option>
                </select>
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="all">{lang === 'ur' ? 'تمام اقسام' : 'All Types'}</option>
                  <option value="incoming">Incoming</option>
                  <option value="outgoing">Outgoing</option>
                </select>
                <button
                  onClick={handleExportCsv}
                  className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
                      <th className="p-4">Ref ID</th>
                      <th className="p-4">{lang === 'ur' ? 'تفصیل' : 'Description'}</th>
                      <th className="p-4">{lang === 'ur' ? 'فریق' : 'Counterparty'}</th>
                      <th className="p-4">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
                      <th className="p-4">{lang === 'ur' ? 'اسٹیٹس' : 'Status'}</th>
                      <th className="p-4 text-right">{lang === 'ur' ? 'رقم' : 'Amount'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 font-mono">
                    {transactions.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedReceipt(t)}
                        className="hover:bg-slate-800/40 transition cursor-pointer"
                      >
                        <td className="p-4 text-emerald-400 font-semibold">{t.id}</td>
                        <td className="p-4 font-sans font-medium text-white">{t.title}</td>
                        <td className="p-4 font-sans text-slate-300">{t.recipientOrSender}</td>
                        <td className="p-4 text-slate-400 text-[11px]">{t.date}</td>
                        <td className="p-4">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-sans">
                            <CheckCircle2 className="w-3 h-3" />
                            {t.status}
                          </span>
                        </td>
                        <td
                          className={`p-4 text-right font-bold text-sm ${
                            t.type === 'incoming' ? 'text-emerald-400' : 'text-slate-200'
                          }`}
                        >
                          {t.type === 'incoming' ? '+' : '-'} {balances[t.currency].symbol} {t.amount.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: BACKUPS & AUDIT */}
        {activeTab === 'backups' && (
          <BackupTab
            lang={lang}
            isAdmin={user.role === 'admin'}
            data={backupData}
            auditLogs={auditLogs}
            onRefresh={() => loadBackupsAndLogs(user)}
            onRestored={() => loadAllWorkspaceData(user)}
          />
        )}

        {/* TAB 6.5: SETTINGS & PAY-ME */}
        {activeTab === 'settings' && (
          <SettingsTab
            lang={lang}
            user={user}
            onUserUpdated={(updated) => {
              setUser(updated);
              setLang(updated.preferredLanguage);
              setActiveCurrency(updated.preferredCurrency);
              setShowBalance(!updated.hideBalance);
              void loadBackupsAndLogs(updated);
            }}
            onOpenPayMe={(handle) => openPublicLink('me', handle)}
          />
        )}

        {/* TAB 7: VERCEL STATUS (PRESERVED) */}
        {activeTab === 'vercel-guide' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="rounded-2xl bg-gradient-to-br from-emerald-950/40 via-slate-900 to-slate-900 border border-emerald-500/40 p-6 sm:p-8">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">
                    {lang === 'ur'
                      ? 'ورسل بلڈ اور فل اسٹیک بیک اینڈ کی صورتحال'
                      : 'Vercel Deployment & Full-Stack Backend Status'}
                  </h2>
                  <p className="text-xs text-emerald-300 font-mono">
                    Status: Dependency Conflicts Resolved • Express Backend + Backup System Active
                  </p>
                </div>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                {lang === 'ur'
                  ? 'تمام پیکیج کنفلکٹس مستقل طور پر حل ہو چکے ہیں۔ یہ ایپ اب مکمل Express سرور، scrypt آتھینٹیکیشن، مستقل JSON ڈیٹا بیس اور SHA-256 تصدیق شدہ بیک اپ سسٹم کے ساتھ چل رہی ہے۔'
                  : 'All dependency conflicts remain permanently resolved. The app now runs a full Express backend with scrypt authentication, atomic persistent storage, and SHA-256 verified backup/restore snapshots.'}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <span>Deployment Commands</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-[11px] text-slate-300">
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-500 block">Development:</span>
                  <span className="text-emerald-400 font-bold">npm run dev</span>
                </div>
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-500 block">Production Build:</span>
                  <span className="text-emerald-400 font-bold">npm run build</span>
                </div>
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-500 block">Start Full-Stack:</span>
                  <span className="text-emerald-400 font-bold">npm start</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Deposit Modal */}
      {showDepositModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleDeposit}
            className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {lang === 'ur' ? `والٹ میں رقم جمع کریں (${activeCurrency})` : `Add Funds (${activeCurrency})`}
              </h3>
              <button type="button" onClick={() => setShowDepositModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="number"
              required
              min="1"
              step="any"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white font-mono"
            />
            <input
              type="text"
              value={depositSource}
              onChange={(e) => setDepositSource(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white"
            />
            <button
              type="submit"
              disabled={walletBusy}
              className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-sm"
            >
              {lang === 'ur' ? 'جمع کریں' : 'Confirm Deposit'}
            </button>
          </form>
        </div>
      )}

      {/* FX Convert Modal */}
      {showConvertModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConvertCurrency}
            className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {lang === 'ur' ? 'کرنسی تبادلہ (FX Swap)' : 'FX Currency Conversion'}
              </h3>
              <button type="button" onClick={() => setShowConvertModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={convertFrom}
                onChange={(e) => setConvertFrom(e.target.value as Currency)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
              >
                {(['PKR', 'USD', 'EUR', 'AED'] as Currency[]).map((c) => (
                  <option key={c} value={c}>From: {c}</option>
                ))}
              </select>
              <select
                value={convertTo}
                onChange={(e) => setConvertTo(e.target.value as Currency)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
              >
                {(['PKR', 'USD', 'EUR', 'AED'] as Currency[]).map((c) => (
                  <option key={c} value={c}>To: {c}</option>
                ))}
              </select>
            </div>
            <input
              type="number"
              required
              min="1"
              step="any"
              value={convertAmount}
              onChange={(e) => setConvertAmount(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white font-mono"
            />
            <button
              type="submit"
              disabled={walletBusy}
              className="w-full py-2.5 rounded-xl bg-indigo-500 text-white font-bold text-sm"
            >
              {lang === 'ur' ? 'تبادلہ کریں' : 'Convert Now'}
            </button>
          </form>
        </div>
      )}

      {/* Receipt Modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {lang === 'ur' ? 'ٹرانزیکشن رسید' : 'Transaction Receipt'}
              </h3>
              <button onClick={() => setSelectedReceipt(null)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono">
              <div className="flex justify-between"><span className="text-slate-500">ID</span><span className="text-emerald-400">{selectedReceipt.id}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Type</span><span>{selectedReceipt.type}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Amount</span><span className="font-bold">{selectedReceipt.currency} {selectedReceipt.amount.toLocaleString()}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Party</span><span className="text-right font-sans">{selectedReceipt.recipientOrSender}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Date</span><span>{selectedReceipt.date}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Rail</span><span>{selectedReceipt.rail || 'Standard'}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Status</span><span className="text-emerald-400">{selectedReceipt.status}</span></div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(
                    `${window.location.origin}/receipt/${selectedReceipt.id}`,
                    `rcpt-${selectedReceipt.id}`
                  )
                }
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedId === `rcpt-${selectedReceipt.id}` ? 'Copied Link' : 'Copy HTTPS Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = selectedReceipt.id;
                  setSelectedReceipt(null);
                  openPublicLink('receipt', id);
                }}
                className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Receipt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950/80 px-4 py-6 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-300">ZaynoorPay</span>
            <span>•</span>
            <span>{lang === 'ur' ? 'تمام حقوق محفوظ ہیں © 2026' : 'All rights reserved © 2026'}</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span className="text-emerald-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Full-Stack Backend • Encrypted Card Vault • SHA-256 Backups
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
