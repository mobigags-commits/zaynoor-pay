import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Printer,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Lock,
} from 'lucide-react';
import { api } from '../api';
import type { Currency } from '../types';

interface PublicReceiptProps {
  receiptId: string;
  onExit: () => void;
}

interface ReceiptData {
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
}

export const PublicReceipt: React.FC<PublicReceiptProps> = ({ receiptId, onExit }) => {
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getPublicReceipt(receiptId)
      .then((res) => {
        if (active) setReceipt(res.receipt);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Receipt not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [receiptId]);

  const copyLink = () => {
    const url = receipt?.receiptUrl || (typeof window !== 'undefined' ? window.location.href : '');
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between print:hidden">
          <button
            type="button"
            onClick={onExit}
            className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to ZaynoorPay</span>
          </button>
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
            <Lock className="w-2.5 h-2.5" /> HTTPS Verified
          </span>
        </div>

        <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-6 shadow-2xl space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
              <span>Loading verified receipt...</span>
            </div>
          ) : error || !receipt ? (
            <div className="py-10 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <div className="text-sm font-bold text-white">Receipt Not Found</div>
              <p className="text-xs text-slate-400">{error || 'Unable to verify this receipt link.'}</p>
            </div>
          ) : (
            <>
              <div className="text-center space-y-2 pb-4 border-b border-slate-800">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="text-xs font-mono text-emerald-400 uppercase tracking-wider">
                  ZaynoorPay Verified Receipt
                </div>
                <div className="text-3xl font-bold font-mono text-white">
                  {receipt.currency} {receipt.amount.toLocaleString()}
                </div>
                <div className="text-xs text-slate-400">{receipt.title}</div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Receipt ID</span>
                  <span className="font-mono text-white">{receipt.id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Merchant / Account</span>
                  <span className="text-white font-semibold">{receipt.merchantName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Status</span>
                  <span className="text-emerald-400 font-semibold uppercase">{receipt.status}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Payment Rail</span>
                  <span className="text-slate-200">{receipt.rail}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Fee</span>
                  <span className="font-mono text-slate-200">
                    {receipt.currency} {receipt.fee.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Reference</span>
                  <span className="font-mono text-slate-200">{receipt.reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Date & Time</span>
                  <span className="font-mono text-slate-200">{receipt.date}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 text-[11px] text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Personal account emails and balances are hidden on public receipt permalinks.</span>
              </div>

              <div className="flex gap-2 print:hidden">
                <button
                  type="button"
                  onClick={copyLink}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied Link' : 'Copy HTTPS Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Receipt</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
