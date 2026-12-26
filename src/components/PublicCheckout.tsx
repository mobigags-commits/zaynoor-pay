import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  CreditCard,
  Landmark,
  Zap,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
  Lock,
  Copy,
} from 'lucide-react';
import { api } from '../api';
import { QrMatrix } from './QrMatrix';
import type { Currency, Language } from '../types';

interface PublicCheckoutProps {
  kind: 'pay' | 'checkout';
  targetId: string;
  lang: Language;
  onExit: () => void;
}

interface CheckoutDetails {
  kind: 'payment_link' | 'checkout_session';
  id: string;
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
}

interface ReceiptData {
  transactionId: string;
  reference: string;
  amount: number;
  currency: Currency;
  description: string;
  method: string;
  payerName: string;
  paidAt: string;
}

export const PublicCheckout: React.FC<PublicCheckoutProps> = ({ kind, targetId, lang, onExit }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutDetails | null>(null);
  const [payerName, setPayerName] = useState('');
  const [method, setMethod] = useState('Raast Instant');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getPublicCheckout(kind, targetId);
        if (active) setCheckout(res.checkout);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load checkout page');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [kind, targetId]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkout) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.completePublicCheckout(kind, targetId, {
        payerName: payerName.trim() || 'Online Customer',
        method,
      });
      setReceipt(res.receipt);
      setCheckout({ ...checkout, status: 'paid', transactionId: res.receipt.transactionId, paidAt: res.receipt.paidAt });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  };

  const isAlreadyPaid = checkout?.status === 'paid';
  const isDisabled = checkout?.status === 'disabled' || checkout?.status === 'expired';

  return (
    <div
      className={`min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 ${
        lang === 'ur' ? 'font-urdu' : ''
      }`}
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
    >
      <div className="w-full max-w-lg space-y-5">
        <div className="flex items-center justify-between">
          <button
            onClick={onExit}
            className="text-xs text-slate-400 hover:text-white flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'ur' ? 'ڈیش بورڈ پر واپس جائیں' : 'Back to Dashboard'}</span>
          </button>
          <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
            <Lock className="w-3 h-3" /> HTTPS Secured Checkout
          </span>
        </div>

        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center text-slate-950 font-black text-lg">
                ZP
              </div>
              <div>
                <div className="text-sm font-bold text-white">{checkout?.merchantName || 'ZaynoorPay Checkout'}</div>
                <div className="text-[11px] font-mono text-slate-400">{targetId}</div>
              </div>
            </div>
            {checkout && <QrMatrix value={checkout.url} size={52} />}
          </div>

          {loading && (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Loading invoice...</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && checkout && (
            <>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-xs text-slate-400">{checkout.description}</div>
                <div className="flex items-baseline justify-between">
                  <div className="text-3xl font-extrabold font-mono text-emerald-400">
                    {checkout.currency} {checkout.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                      isAlreadyPaid
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : isDisabled
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-indigo-500/20 text-indigo-300'
                    }`}
                  >
                    {checkout.status}
                  </span>
                </div>
              </div>

              {receipt || isAlreadyPaid ? (
                <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{lang === 'ur' ? 'ادائیگی کامیابی سے مکمل ہو گئی!' : 'Payment Verified & Settled!'}</span>
                  </div>
                  <div className="space-y-1 font-mono text-[11px] text-slate-200">
                    <div>Ref: {receipt?.transactionId || checkout.transactionId}</div>
                    <div>Invoice: {checkout.id}</div>
                    {receipt && <div>Payer: {receipt.payerName} ({receipt.method})</div>}
                  </div>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(receipt?.transactionId || checkout.transactionId || checkout.id);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold inline-flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copied!' : 'Copy Receipt ID'}</span>
                  </button>
                </div>
              ) : isDisabled ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                  {lang === 'ur' ? 'یہ ادائیگی لنک غیر فعال ہے۔' : 'This payment link is currently disabled or expired.'}
                </div>
              ) : (
                <form onSubmit={handlePay} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {lang === 'ur' ? 'ادائیگی کرنے والے کا نام' : 'Your Full Name / Business'}
                    </label>
                    <input
                      type="text"
                      required
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder={lang === 'ur' ? 'مثال: احمد خان' : 'e.g., Ahmed Khan'}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">
                      {lang === 'ur' ? 'ادائیگی کا طریقہ منتخب کریں' : 'Select Payment Method'}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {[
                        { label: 'Raast Instant', icon: Zap },
                        { label: 'Visa / Card', icon: CreditCard },
                        { label: 'Bank Transfer', icon: Landmark },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        const active = method === opt.label;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setMethod(opt.label)}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                            <span className="text-[10px] font-semibold">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    <span>
                      {lang === 'ur'
                        ? `${checkout.currency} ${checkout.amount.toLocaleString()} ادا کریں`
                        : `Pay ${checkout.currency} ${checkout.amount.toLocaleString()}`}
                    </span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
