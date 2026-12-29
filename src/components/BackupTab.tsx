import React, { useRef, useState } from 'react';
import {
  Database,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Clock,
  HardDrive,
  FileJson,
  Activity,
  Plus,
} from 'lucide-react';
import { api } from '../api';
import type { AuditLogEntry, BackupListResponse, Language } from '../types';

interface BackupTabProps {
  lang: Language;
  isAdmin: boolean;
  data: BackupListResponse | null;
  auditLogs: AuditLogEntry[];
  onRefresh: () => Promise<void>;
  onRestored: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupTab: React.FC<BackupTabProps> = ({
  lang,
  isAdmin,
  data,
  auditLogs,
  onRefresh,
  onRestored,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifyMap, setVerifyMap] = useState<Record<string, { valid: boolean; reason?: string }>>({});
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [autoEnabled, setAutoEnabled] = useState<boolean>(data?.settings.autoBackupEnabled ?? true);
  const [intervalHours, setIntervalHours] = useState<number>(data?.settings.intervalHours ?? 6);
  const [maxBackups, setMaxBackups] = useState<number>(data?.settings.maxBackups ?? 20);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 5000);
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.createBackup(label.trim() || `Manual Snapshot ${new Date().toISOString().slice(0, 10)}`);
      setLabel('');
      showToast(
        'ok',
        lang === 'ur'
          ? `بیک اپ کامیابی سے محفوظ ہو گیا: ${res.backup.id}`
          : `Backup snapshot created: ${res.backup.id}`
      );
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create backup');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (id: string) => {
    try {
      const res = await api.verifyBackup(id);
      setVerifyMap((prev) => ({ ...prev, [id]: res }));
      if (res.valid) {
        showToast('ok', lang === 'ur' ? `بیک اپ ${id} مکمل درست اور محفوظ ہے (SHA-256 تصدیق شدہ)` : `Snapshot ${id} verified intact (SHA-256 OK)`);
      } else {
        showToast('err', res.reason || 'Verification failed');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Verification error');
    }
  };

  const handleDownload = async (id: string, filename: string) => {
    try {
      const blob = await api.downloadBackupBlob(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('ok', lang === 'ur' ? `فائل ڈاؤن لوڈ شروع: ${filename}` : `Downloaded ${filename}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Download failed');
    }
  };

  const handleRestore = async (id: string) => {
    setBusy(true);
    try {
      const res = await api.restoreBackup(id);
      setConfirmRestoreId(null);
      showToast(
        'ok',
        lang === 'ur'
          ? `بیک اپ بحال ہو گیا۔ حفاظتی کاپی: ${res.safetyBackup.id}`
          : `Restored from ${id}. Safety backup saved: ${res.safetyBackup.id}`
      );
      await onRestored();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await api.deleteBackup(id);
      setConfirmDeleteId(null);
      showToast('ok', lang === 'ur' ? `بیک اپ حذف کر دیا گیا: ${id}` : `Deleted snapshot ${id}`);
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.importBackup(parsed);
      showToast(
        'ok',
        lang === 'ur'
          ? `فائل سے ڈیٹا بیس کامیابی سے بحال ہو گیا (حفاظتی بیک اپ: ${res.safetyBackup.id})`
          : `Database restored from uploaded file (safety backup: ${res.safetyBackup.id})`
      );
      await onRestored();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Invalid backup JSON file');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.updateBackupSettings({
        autoBackupEnabled: autoEnabled,
        intervalHours,
        maxBackups,
      });
      showToast('ok', lang === 'ur' ? 'آٹو بیک اپ سیٹنگز محفوظ ہو گئیں' : 'Auto-backup schedule saved');
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save backup policy');
    } finally {
      setBusy(false);
    }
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

      {/* Header Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{lang === 'ur' ? 'ڈیٹا بیس سائز' : 'Active Database Size'}</span>
            <HardDrive className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {formatBytes(data?.storage.dbSizeBytes ?? 0)}
          </div>
          <div className="text-[11px] text-emerald-400">
            {lang === 'ur' ? 'ایٹمک JSON اسٹور • محفوظ رائٹس' : 'Atomic write + mutex protected'}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{lang === 'ur' ? 'محفوظ بیک اپس کی تعداد' : 'Stored Snapshots'}</span>
            <Database className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {data?.storage.backupCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            {formatBytes(data?.storage.totalBackupsSizeBytes ?? 0)} {lang === 'ur' ? 'کل اسپیس' : 'total'}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{lang === 'ur' ? 'آخری بیک اپ کا وقت' : 'Last Backup'}</span>
            <Clock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-sm font-bold font-mono text-white">
            {data?.settings.lastBackupAt
              ? data.settings.lastBackupAt.replace('T', ' ').slice(0, 19)
              : lang === 'ur'
              ? 'ابھی تک نہیں بنا'
              : 'Not yet created'}
          </div>
          <div className="text-[11px] text-emerald-400">
            {data?.settings.autoBackupEnabled
              ? lang === 'ur'
                ? `آٹو بیک اپ فعال (ہر ${data.settings.intervalHours} گھنٹے)`
                : `Auto-backup active (every ${data.settings.intervalHours}h)`
              : lang === 'ur'
              ? 'آٹو بیک اپ بند'
              : 'Auto-backup paused'}
          </div>
        </div>
      </div>

      {!isAdmin && (
        <div className="rounded-2xl bg-slate-900/70 border border-amber-500/30 p-5 text-xs text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {lang === 'ur'
              ? 'مکمل ڈیٹا بیس بیک اپ اور بحالی (Restore) کے اختیارات صرف ایڈمن اکاؤنٹ کے لیے ہیں۔ نیچے آپ اپنی ایکٹیویٹی ہسٹری دیکھ سکتے ہیں۔'
              : 'Full database backup creation and restore controls require Admin privileges. Your personal activity logs are shown below.'}
          </span>
        </div>
      )}

      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Manual Backup + Upload Restore */}
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-5">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'ur' ? 'فوری نیا بیک اپ بنائیں / فائل امپورٹ کریں' : 'Create Snapshot & Import JSON'}</span>
            </h3>

            <form onSubmit={handleCreateBackup} className="space-y-3">
              <label className="block text-xs text-slate-400">
                {lang === 'ur' ? 'بیک اپ کا نام / لیبل' : 'Snapshot Label'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={lang === 'ur' ? 'مثال: ماہانہ کلوزنگ بیک اپ' : 'e.g., Monthly Closing Snapshot'}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
                  <span>{lang === 'ur' ? 'بیک اپ محفوظ کریں' : 'Backup Now'}</span>
                </button>
              </div>
            </form>

            <div className="pt-4 border-t border-slate-800 space-y-3">
              <div className="text-xs text-slate-400">
                {lang === 'ur'
                  ? 'پہلے سے ڈاؤن لوڈ کی گئی .json بیک اپ فائل سے پورا سسٹم بحال (Restore) کریں۔ بحالی سے پہلے ایک حفاظتی کاپی خودکار طور پر محفوظ کی جائے گی۔'
                  : 'Upload a previously exported ZaynoorPay .json snapshot to restore all records. A pre-restore safety backup is created automatically.'}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-semibold flex items-center justify-center gap-2 transition"
              >
                <Upload className="w-4 h-4" />
                <span>{lang === 'ur' ? 'JSON بیک اپ فائل اپ لوڈ اور بحال کریں' : 'Upload & Restore Backup JSON'}</span>
              </button>
            </div>
          </div>

          {/* Auto-Backup Policy */}
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-5">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              <span>{lang === 'ur' ? 'خودکار بیک اپ شیڈول اور پالیسی' : 'Automated Backup Policy'}</span>
            </h3>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">
                    {lang === 'ur' ? 'خودکار شیڈول بیک اپ' : 'Enable Scheduled Auto-Backups'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {lang === 'ur' ? 'مقررہ وقفے کے بعد خود بخود سنیپ شاٹ محفوظ ہو' : 'Automatically capture verified snapshots on schedule'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoEnabled}
                  onChange={(e) => setAutoEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {lang === 'ur' ? 'وقفہ (گھنٹوں میں)' : 'Interval (Hours)'}
                  </label>
                  <select
                    value={intervalHours}
                    onChange={(e) => setIntervalHours(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  >
                    <option value={1}>1h</option>
                    <option value={3}>3h</option>
                    <option value={6}>6h</option>
                    <option value={12}>12h</option>
                    <option value={24}>24h</option>
                    <option value={168}>7d (168h)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {lang === 'ur' ? 'زیادہ سے زیادہ بیک اپس' : 'Retention Count'}
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={100}
                    value={maxBackups}
                    onChange={(e) => setMaxBackups(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition"
              >
                {lang === 'ur' ? 'شیڈول سیٹنگز محفوظ کریں' : 'Save Backup Schedule'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Snapshot History Table */}
      {isAdmin && (
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <FileJson className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'ur' ? 'تمام محفوظ بیک اپ سنیپ شاٹس' : 'Backup Snapshots History'}</span>
            </h3>
            <button
              onClick={onRefresh}
              className="text-xs text-slate-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{lang === 'ur' ? 'ریفریش' : 'Refresh'}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-950/70 border-b border-slate-800 text-slate-400">
                  <th className="p-4">{lang === 'ur' ? 'لیبل و آئی ڈی' : 'Snapshot'}</th>
                  <th className="p-4">{lang === 'ur' ? 'قسم' : 'Trigger'}</th>
                  <th className="p-4">{lang === 'ur' ? 'ریکارڈز' : 'Records'}</th>
                  <th className="p-4">{lang === 'ur' ? 'سائز' : 'Size'}</th>
                  <th className="p-4">{lang === 'ur' ? 'تاریخ' : 'Created'}</th>
                  <th className="p-4 text-right">{lang === 'ur' ? 'اقدامات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {(data?.backups ?? []).map((b) => {
                  const verification = verifyMap[b.id];
                  return (
                    <tr key={b.id} className="hover:bg-slate-800/30 transition">
                      <td className="p-4">
                        <div className="font-semibold text-white">{b.label}</div>
                        <div className="text-[10px] font-mono text-slate-400">{b.id}</div>
                        {verification && (
                          <div
                            className={`text-[10px] mt-1 font-mono ${
                              verification.valid ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {verification.valid ? 'SHA-256 Verified' : verification.reason}
                          </div>
                        )}
                      </td>
                      <td className="p-4">
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300">
                          {b.trigger}
                        </span>
                      </td>
                      <td className="p-4 font-mono text-[11px] text-slate-300">
                        U:{b.counts.users} • T:{b.counts.transactions} • L:{b.counts.paymentLinks} • C:{b.counts.cards} • B:{b.counts.beneficiaries ?? 0} • W:{b.counts.webhookLogs ?? 0}
                      </td>
                      <td className="p-4 font-mono text-slate-300">{formatBytes(b.sizeBytes)}</td>
                      <td className="p-4 font-mono text-[11px] text-slate-400">
                        {b.createdAt.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleVerify(b.id)}
                            title="Verify SHA-256"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDownload(b.id, b.filename)}
                            title="Download JSON"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-slate-700"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {confirmRestoreId === b.id ? (
                            <button
                              onClick={() => handleRestore(b.id)}
                              disabled={busy}
                              className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[10px]"
                            >
                              {lang === 'ur' ? 'تصدیق کریں' : 'Confirm'}
                            </button>
                          ) : (
                            <button
                              onClick={() => setConfirmRestoreId(b.id)}
                              title="Restore snapshot"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {confirmDeleteId === b.id ? (
                            <button
                              onClick={() => handleDelete(b.id)}
                              disabled={busy}
                              className="px-2 py-1 rounded-lg bg-rose-500 text-white font-bold text-[10px]"
                            >
                              {lang === 'ur' ? 'حذف' : 'Delete'}
                            </button>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(b.id)}
                              title="Delete snapshot"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-400 border border-slate-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {(data?.backups ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500 text-xs">
                      {lang === 'ur' ? 'ابھی کوئی بیک اپ موجود نہیں ہے۔' : 'No snapshots stored yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Security & Activity Audit Log */}
      <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-400" />
            <span>{lang === 'ur' ? 'سسٹم و سیکیورٹی آڈٹ لاگ' : 'Security & Backend Audit Log'}</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-400">{auditLogs.length} entries</span>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-6 py-3 flex items-center justify-between gap-4 text-xs hover:bg-slate-800/20">
              <div className="space-y-0.5 min-w-0">
                <div className="text-slate-200 font-medium truncate">{log.summary}</div>
                <div className="text-[10px] font-mono text-slate-500">
                  {log.action} • {log.userEmail}
                </div>
              </div>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {log.createdAt.replace('T', ' ').slice(0, 19)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
