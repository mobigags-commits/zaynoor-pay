import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Mail,
  User,
  Building2,
  Globe,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Database,
} from 'lucide-react';
import { api } from '../api';
import type { Currency, Language, UserProfile } from '../types';

interface AuthGateProps {
  needsSetup: boolean;
  lang: Language;
  onToggleLang: () => void;
  onAuthenticated: (token: string, user: UserProfile, initialSecretKey?: string) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  needsSetup,
  lang,
  onToggleLang,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(needsSetup ? 'register' : 'login');
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [preferredCurrency, setPreferredCurrency] = useState<Currency>('PKR');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({
          name: name.trim(),
          email: email.trim(),
          password,
          businessName: businessName.trim() || name.trim(),
          preferredLanguage: lang,
          preferredCurrency,
        });
        onAuthenticated(res.token, res.user, res.initialSecretKey);
      } else {
        const res = await api.login({ email: email.trim(), password });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 ${
        lang === 'ur' ? 'font-urdu' : ''
      }`}
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
    >
      <div className="fixed top-4 right-4">
        <button
          onClick={onToggleLang}
          className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 transition"
        >
          <Globe className="w-3.5 h-3.5 text-indigo-400" />
          <span>{lang === 'ur' ? 'English' : 'اردو'}</span>
        </button>
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center shadow-xl shadow-emerald-500/20 text-slate-950 font-black text-2xl tracking-tighter">
            ZP
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              {lang === 'ur' ? 'زینور پے بیک اینڈ والٹ' : 'ZaynoorPay Backend Console'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {needsSetup
                ? lang === 'ur'
                  ? 'پہلی بار سیٹ اپ: اپنا اونر / ایڈمن اکاؤنٹ بنائیں تاکہ تمام ڈیٹا اور بیک اپ محفوظ ہوں'
                  : 'First-run setup: create your Owner Admin account to initialize database & backups'
                : lang === 'ur'
                ? 'اپنے محفوظ اکاؤنٹ میں سائن ان کریں'
                : 'Sign in to access your wallets, cards, APIs, and backups'}
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 sm:p-7 shadow-2xl space-y-5">
          {!needsSetup && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 rounded-lg font-semibold transition ${
                  mode === 'login' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'ur' ? 'سائن ان' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 rounded-lg font-semibold transition ${
                  mode === 'register' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'ur' ? 'نیا اکاؤنٹ' : 'Create Account'}
              </button>
            </div>
          )}

          {needsSetup && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>
                {lang === 'ur'
                  ? 'یہ پہلا اکاؤنٹ ایڈمن ہوگا اور اس کے لیے ملٹی کرنسی والٹ، ٹرانزیکشنز، ورچوئل کارڈ، مرچنٹ کیز اور آٹو بیک اپ خودکار طور پر تیار ہو جائیں گے۔'
                  : 'This first account becomes Admin and automatically initializes starter wallets, ledger, virtual card, API keys, and backup snapshot.'}
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {lang === 'ur' ? 'مکمل نام' : 'Full Name'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={lang === 'ur' ? 'مثال: زین علی' : 'e.g., Zain Ali'}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {lang === 'ur' ? 'بزنس کا نام (اختیاری)' : 'Business Name (Optional)'}
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder={lang === 'ur' ? 'مثال: زینور انٹرپرائز' : 'e.g., Zaynoor Enterprise'}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {lang === 'ur' ? 'بنیادی کرنسی' : 'Default Currency'}
                  </label>
                  <select
                    value={preferredCurrency}
                    onChange={(e) => setPreferredCurrency(e.target.value as Currency)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  >
                    <option value="PKR">PKR (Rs.)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="AED">AED (AED)</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {lang === 'ur' ? 'ای میل ایڈریس' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {lang === 'ur' ? 'پاس ورڈ (کم از کم 8 حروف)' : 'Password (min 8 characters)'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-sm hover:opacity-95 transition shadow-lg shadow-emerald-500/20 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>
                {mode === 'register'
                  ? needsSetup
                    ? lang === 'ur'
                      ? 'بیک اینڈ سیٹ اپ اور اکاؤنٹ بنائیں'
                      : 'Complete Setup & Create Admin'
                    : lang === 'ur'
                    ? 'اکاؤنٹ بنائیں'
                    : 'Create Account'
                  : lang === 'ur'
                  ? 'سائن ان کریں'
                  : 'Sign In'}
              </span>
            </button>
          </form>
        </div>

        <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            scrypt + Signed Bearer Auth
          </span>
          <span className="flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-indigo-400" />
            Atomic DB + SHA-256 Backups
          </span>
        </div>
      </div>
    </div>
  );
};
