import React, { useState } from 'react';
import {
  User,
  Lock,
  Link2,
  Copy,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  ExternalLink,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api';
import type { Currency, Language, UserProfile } from '../types';
import { QrMatrix } from './QrMatrix';

interface SettingsTabProps {
  lang: Language;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onOpenPayMe: (handle: string) => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  lang,
  user,
  onUserUpdated,
  onOpenPayMe,
}) => {
  const [name, setName] = useState(user.name);
  const [businessName, setBusinessName] = useState(user.businessName);
  const [raastId, setRaastId] = useState(user.raastId);
  const [publicHandle, setPublicHandle] = useState(user.publicHandle || '');
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(user.preferredLanguage);
  const [preferredCurrency, setPreferredCurrency] = useState<Currency>(user.preferredCurrency);
  const [hideBalance, setHideBalance] = useState(Boolean(user.hideBalance));

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const resolvedHandle = (user.publicHandle || publicHandle || 'merchant').toLowerCase();
  const payMeUrl = user.payMeUrl && user.payMeUrl.startsWith('http')
    ? user.payMeUrl
    : `${origin}/me/${resolvedHandle}`;

  const flash = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 5000);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        name: name.trim(),
        businessName: businessName.trim(),
        raastId: raastId.trim(),
        publicHandle: publicHandle.trim(),
        preferredLanguage,
        preferredCurrency,
        hideBalance,
      });
      setPublicHandle(res.user.publicHandle || '');
      onUserUpdated(res.user);
      flash(
        'ok',
        lang === 'ur'
          ? 'پروفائل اور اکاؤنٹ ترجیحات کامیابی سے محفوظ ہو گئیں۔'
          : 'Profile and account preferences saved to backend.'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      flash(
        'err',
        lang === 'ur'
          ? 'نیا پاس ورڈ کم از کم 8 حروف کا ہونا چاہیے۔'
          : 'New password must be at least 8 characters.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      flash(
        'err',
        lang === 'ur' ? 'نئے پاس ورڈز آپس میں نہیں ملتے۔' : 'New passwords do not match.'
      );
      return;
    }
    setSavingPassword(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      flash(
        'ok',
        lang === 'ur'
          ? 'پاس ورڈ کامیابی سے تبدیل اور محفوظ ہو گیا۔'
          : 'Password updated successfully.'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setSavingPassword(false);
    }
  };

  const copyPayMe = () => {
    navigator.clipboard.writeText(payMeUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
          }`}
        >
          {statusMsg.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Shareable Personal Pay-Me HTTPS Link Card */}
      <div className="rounded-2xl bg-gradient-to-br from-emerald-950/40 via-slate-900/90 to-slate-950 border border-emerald-500/30 p-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2.5 flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
              <Link2 className="w-3 h-3" />
              <span>{lang === 'ur' ? 'آپ کا ذاتی HTTPS Pay-Me لنک' : 'Public HTTPS Pay-Me Link'}</span>
            </div>
            <h3 className="text-lg font-bold text-white">
              {user.businessName || user.name} (@{resolvedHandle})
            </h3>
            <p className="text-xs text-slate-400">
              {lang === 'ur'
                ? 'یہ لنک یا QR کوڈ کسی کو بھی بھیجیں — ادائیگی براہِ راست آپ کے ZaynoorPay والٹ میں موصول ہو کر ڈیٹا بیس میں محفوظ ہو گی۔'
                : 'Share this HTTPS link or QR code with clients to receive instant deposits straight into your wallet.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-emerald-300 truncate max-w-full">
                {payMeUrl}
              </div>
              <button
                type="button"
                onClick={copyPayMe}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (lang === 'ur' ? 'کاپی ہو گیا' : 'Copied') : (lang === 'ur' ? 'کاپی کریں' : 'Copy')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPayMe(resolvedHandle)}
                className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'صفحہ کھولیں' : 'Open Page'}</span>
              </button>
            </div>
          </div>
          <div className="shrink-0">
            <QrMatrix value={payMeUrl} size={96} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile & Preferences Form */}
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <User className="w-4 h-4 text-emerald-400" />
            <span>{lang === 'ur' ? 'پروفائل اور ڈیش بورڈ ترجیحات' : 'Profile & Workspace Preferences'}</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'مکمل نام' : 'Full Name'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'کاروبار کا نام' : 'Business Name'}
              </label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'Raast آئی ڈی' : 'Raast ID'}
              </label>
              <input
                type="text"
                value={raastId}
                onChange={(e) => setRaastId(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'Pay-Me یوزرنیم (/me/...)' : 'Public Pay-Me Handle'}
              </label>
              <input
                type="text"
                value={publicHandle}
                onChange={(e) => setPublicHandle(e.target.value)}
                placeholder="zaynoor-pay"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono text-emerald-300 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'پہلے سے طے شدہ زبان' : 'Preferred Language'}
              </label>
              <select
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value as Language)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white"
              >
                <option value="ur">اردو (RTL)</option>
                <option value="en">English (LTR)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'بنیادی کرنسی' : 'Default Currency'}
              </label>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value as Currency)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono text-white"
              >
                <option value="PKR">PKR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="AED">AED</option>
              </select>
            </div>
          </div>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
            <div className="flex items-center gap-2.5">
              {hideBalance ? (
                <EyeOff className="w-4 h-4 text-amber-400" />
              ) : (
                <Eye className="w-4 h-4 text-emerald-400" />
              )}
              <div>
                <div className="text-xs font-semibold text-white">
                  {lang === 'ur' ? 'بیلنس خفیہ رکھیں (پرائیویسی موڈ)' : 'Hide Balances by Default'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {lang === 'ur' ? 'لاگ ان کے بعد رقم چھپی ہوئی نظر آئے' : 'Saved across sessions in backend'}
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={hideBalance}
              onChange={(e) => setHideBalance(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>

          <div className="text-[11px] text-slate-500 font-mono">
            {lang === 'ur' ? 'ای میل:' : 'Email:'} {user.email} • {lang === 'ur' ? 'رول:' : 'Role:'} {user.role.toUpperCase()}
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {savingProfile
                ? lang === 'ur'
                  ? 'محفوظ ہو رہا ہے...'
                  : 'Saving...'
                : lang === 'ur'
                ? 'ترجیحات محفوظ کریں'
                : 'Save Profile Settings'}
            </span>
          </button>
        </form>

        {/* Change Password Form */}
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-cyan-400" />
              <span>{lang === 'ur' ? 'پاس ورڈ تبدیل کریں' : 'Account Password & Security'}</span>
            </h3>

            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                {lang === 'ur'
                  ? 'تمام پاس ورڈز سرور پر scrypt ہیشنگ کے ساتھ محفوظ کیے جاتے ہیں۔ نیا پاس ورڈ کم از کم 8 حروف کا ہونا چاہیے۔'
                  : 'Passwords are protected with salted scrypt hashing on the backend. Choose a unique passphrase with 8+ characters.'}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'موجودہ پاس ورڈ' : 'Current Password'}
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'نیا پاس ورڈ' : 'New Password'}
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ur' ? 'نئے پاس ورڈ کی تصدیق' : 'Confirm New Password'}
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Lock className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {savingPassword
                ? lang === 'ur'
                  ? 'تبدیل ہو رہا ہے...'
                  : 'Updating...'
                : lang === 'ur'
                ? 'پاس ورڈ اپ ڈیٹ کریں'
                : 'Update Password'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
