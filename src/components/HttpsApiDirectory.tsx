import React, { useEffect, useState } from 'react';
import { Globe, Copy, CheckCircle2, Play, Link2, Lock, FileJson } from 'lucide-react';
import { api } from '../api';
import type { Language } from '../types';

interface HttpsApiDirectoryProps {
  lang: Language;
  publicHandle?: string;
}

export const HttpsApiDirectory: React.FC<HttpsApiDirectoryProps> = ({ lang, publicHandle }) => {
  const [info, setInfo] = useState<{
    baseUrl: string;
    openApiSpec: string;
    sitemap: string;
    robots: string;
    endpoints: Array<{ method: string; path: string; auth: string }>;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ path: string; ok: boolean; preview: string } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .v1Health()
      .then((res) => {
        if (active) setInfo(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const testEndpoint = async (path: string) => {
    try {
      const res = await fetch(path);
      const txt = await res.text();
      setTestResult({
        path,
        ok: res.ok,
        preview: `${res.status} ${res.statusText}\n${txt.slice(0, 320)}`,
      });
    } catch (err) {
      setTestResult({
        path,
        ok: false,
        preview: err instanceof Error ? err.message : 'Request failed',
      });
    }
  };

  const origin = info?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const quickLinks = [
    { label: 'HTTPS Base URL', url: origin, id: 'base' },
    ...(publicHandle ? [{ label: `Personal Pay-Me Link (@${publicHandle})`, url: `${origin}/me/${publicHandle}`, id: 'payme' }] : []),
    { label: 'REST API v1 Health', url: `${origin}/api/v1/health`, id: 'health' },
    { label: 'OpenAPI 3.0 Spec (JSON)', url: `${origin}/api/v1/openapi.json`, id: 'openapi' },
    { label: 'XML Sitemap (Google SEO)', url: `${origin}/sitemap.xml`, id: 'sitemap' },
    { label: 'Robots.txt', url: `${origin}/robots.txt`, id: 'robots' },
  ];

  return (
    <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            <span>{lang === 'ur' ? 'HTTPS APIs اور لائیو لنکس ڈائریکٹری' : 'HTTPS APIs & Live Links Directory'}</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {lang === 'ur'
              ? 'تمام REST APIs اور چیک آؤٹ لنکس HTTPS کے لیے تیار ہیں۔ پرائیویٹ APIs کے لیے X-API-Key ہیڈر استعمال کریں۔'
              : 'All public SEO, checkout, and Merchant REST API v1 endpoints are ready over HTTPS.'}
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-mono inline-flex items-center gap-1">
          <Lock className="w-3 h-3" /> HTTPS READY
        </span>
      </div>

      {/* Quick Resource Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {quickLinks.map((item) => (
          <div
            key={item.id}
            className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
          >
            <div className="min-w-0">
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                {item.id === 'openapi' ? <FileJson className="w-3 h-3 text-cyan-400" /> : <Link2 className="w-3 h-3 text-emerald-400" />}
                <span>{item.label}</span>
              </div>
              <div className="font-mono text-[11px] text-emerald-300 truncate">{item.url}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {item.id !== 'base' && item.id !== 'payme' && (
                <button
                  type="button"
                  onClick={() => testEndpoint(item.id === 'health' ? '/api/v1/health' : item.id === 'openapi' ? '/api/v1/openapi.json' : item.id === 'sitemap' ? '/sitemap.xml' : '/robots.txt')}
                  className="px-2 py-1 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 text-[10px] font-semibold inline-flex items-center gap-1"
                >
                  <Play className="w-2.5 h-2.5" /> Test
                </button>
              )}
              <button
                type="button"
                onClick={() => copy(item.url, item.id)}
                className="px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[10px] font-mono inline-flex items-center gap-1"
              >
                {copiedKey === item.id ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === item.id ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Live Endpoint Test Output */}
      {testResult && (
        <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono">
            <span className={testResult.ok ? 'text-emerald-400' : 'text-rose-400'}>
              GET {testResult.path}
            </span>
            <button onClick={() => setTestResult(null)} className="text-slate-400 hover:text-white">
              Close
            </button>
          </div>
          <pre className="p-3 text-[11px] font-mono text-slate-200 overflow-x-auto">{testResult.preview}</pre>
        </div>
      )}

      {/* Full Endpoint Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-950/90 border-b border-slate-800 text-slate-400">
              <th className="p-3">Method</th>
              <th className="p-3">HTTPS Endpoint</th>
              <th className="p-3">Auth</th>
              <th className="p-3 text-right">Copy URL / cURL</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 font-mono">
            {(info?.endpoints ?? []).map((ep) => {
              const fullUrl = `${origin}${ep.path}`;
              const curlCmd =
                ep.auth === 'api_key'
                  ? `curl -X ${ep.method} "${fullUrl}" -H "X-API-Key: $ZAYNOOR_SECRET_KEY"`
                  : `curl -X ${ep.method} "${fullUrl}"`;
              const rowKey = `${ep.method}:${ep.path}`;
              return (
                <tr key={rowKey} className="hover:bg-slate-800/30">
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        ep.method === 'POST'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {ep.method}
                    </span>
                  </td>
                  <td className="p-3 text-slate-200">{ep.path}</td>
                  <td className="p-3 text-[10px] text-slate-400">{ep.auth === 'api_key' ? 'X-API-Key' : 'Public'}</td>
                  <td className="p-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => copy(fullUrl, `${rowKey}:url`)}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
                      >
                        {copiedKey === `${rowKey}:url` ? 'Copied' : 'URL'}
                      </button>
                      <button
                        type="button"
                        onClick={() => copy(curlCmd, `${rowKey}:curl`)}
                        className="px-2 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 text-[10px]"
                      >
                        {copiedKey === `${rowKey}:curl` ? 'Copied' : 'cURL'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
