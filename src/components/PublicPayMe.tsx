import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ArrowLeft,
  AlertCircle,
  Loader2,
  Lock,
  Send,
  ExternalLink,
  Copy,
} from 'lucide-react';
import { api } from '../api';
import type { Currency } from '../types';

interface PublicPayMeProps {
  handle: string;
  onExit: () => void;
  onViewReceipt: (txnId: string) => void;
}

export const PublicPayMe: React.FC<PublicPayMeProps> = ({ handle, onExit, onViewReceipt }) => {
  const [profile, setProfile] = useState<{
    handle: string;
    name: string;
    businessName: string;
    raastId: string;
    currencies: Currency[];
    url: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [amount, setAmount] = useState('1000');
  const [currency, setCurrency] = useState<Currency>('PKR');
  const [payerName, setPayerName] = useState('');
  const [note, setNote] = useState('');
  const [method, setMethod] = useState('Raast Instant');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const [receipt, setReceipt] = useState<{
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
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getPublicPayMe(handle)
      .then((res) => {
        if (active) setProfile(res.profile);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Pay-Me profile not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [handle]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Please enter a valid positive amount.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.submitPublicPayMe(handle, {
        amount: num,
        currency,
        payerName: payerName.trim() || 'Online Sender',
        note: note.trim() || `Payment to @${handle}`,
        method,
      });
      setReceipt(res.receipt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete payment');
    } finally {
      setSubmitting(false);
    }
  };

  const copyReceiptUrl = () => {
    if (!receipt) return;
    navigator.clipboard.writeText(receipt.receiptUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to ZaynoorPay</span>
          </button>
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
            <Lock className="w-2.5 h-2.5" /> HTTPS Pay-Me
          </span>
        </div>

        <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-6 shadow-2xl space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
              <span>Loading merchant Pay-Me profile...</span>
            </div>
          ) : !profile ? (
            <div className="py-10 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <div className="text-sm font-bold text-white">Pay-Me Handle Not Found</div>
              <p className="text-xs text-slate-400">{error || `No active account matches @${handle}`}</p>
            </div>
          ) : receipt ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-white">Payment Successful</div>
                <div className="text-2xl font-bold font-mono text-emerald-400">
                  {receipt.currency} {receipt.amount.toLocaleString()}
                </div>
                <div className="text-xs text-slate-400">Sent to {receipt.merchantName}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5 text-left">
                <div className="flex justify-between">
                  <span className="text-slate-400">Receipt ID</span>
                  <span className="font-mono text-white">{receipt.transactionId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Method</span>
                  <span className="text-slate-200">{receipt.method}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Payer</span>
                  <span className="text-slate-200">{receipt.payerName}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copyReceiptUrl}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewReceipt(receipt.transactionId)}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Receipt</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handlePay} className="space-y-4">
              <div className="text-center pb-3 border-b border-slate-800 space-y-1">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-slate-950 font-black text-lg flex items-center justify-center mx-auto">
                  {(profile.businessName || profile.name).charAt(0).toUpperCase()}
                </div>
                <h1 className="text-lg font-bold text-white">{profile.businessName || profile.name}</h1>
                <div className="text-xs font-mono text-emerald-400">
                  @{profile.handle} • Raast: {profile.raastId}
                </div>
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Amount</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Currency</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Currency)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2.5 text-sm font-mono text-white"
                  >
                    {profile.currencies.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Your Name</label>
                <input
                  type="text"
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="e.g. Usman Tariq"
                  required
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Payment Method</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white"
                >
                  <option value="Raast Instant">Raast Instant</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Debit / Credit Card">Debit / Credit Card</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Note / Reference (optional)</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Invoice # or message"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{submitting ? 'Processing...' : `Pay ${currency} ${Number(amount || 0).toLocaleString()}`}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
