import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download, RefreshCw, Search, ChevronLeft, ChevronRight, Activity } from 'lucide-react';

interface HistoryRow {
  id: string;
  time: string;
  direction: 'IN' | 'OUT' | 'INFO';
  type: string;
  accountId: string | null;
  bigoId: string | null;
  nickname: string | null;
  amount: number;
  currency: string | null;
  balanceAfter: number | null;
  description: string | null;
  source: string | null;
}

interface Totals {
  [key: string]: { direction: string; currency: string; amount: number; count: number };
}

const PAGE_SIZE = 50;

const TYPE_LABELS: Record<string, string> = {
  BALANCE_IN: 'Balance received',
  BALANCE_OUT: 'Balance spent',
  LOTTERY_WIN: 'Lottery win',
  PARTICIPATION_BATCH: 'Lottery participation',
};

function buildParams(f: { direction: string; type: string; account: string; from: string; to: string }, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  if (f.direction !== 'all') p.set('direction', f.direction);
  if (f.type) p.set('type', f.type);
  if (f.account.trim()) p.set('account', f.account.trim());
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

export default function HistoryCenter() {
  const [direction, setDirection] = useState('all');
  const [type, setType] = useState('');
  const [account, setAccount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totals, setTotals] = useState<Totals>({});
  const [types, setTypes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intel, setIntel] = useState<any | null>(null);

  const filters = { direction, type, account, from, to };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/history?${buildParams(filters, { page: String(page), limit: String(PAGE_SIZE) })}`);
      const data = await res.json();
      if (!res.ok || data.success === false) throw new Error(data.message || `HTTP ${res.status}`);
      setRows(data.rows || []);
      setTotal(data.total || 0);
      setTotals(data.totals || {});
      setTypes(data.types || []);
      const ip = new URLSearchParams();
      if (account.trim()) ip.set('accountId', account.trim());
      if (from) ip.set('from', from);
      if (to) ip.set('to', to);
      fetch(`/api/lottery/reward-intelligence?${ip.toString()}`)
        .then((r) => r.json())
        .then((d) => { if (d?.success) setIntel(d); })
        .catch(() => {});
    } catch (e: any) {
      setError(e.message || 'Failed to load history');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction, type, account, from, to, page]);

  useEffect(() => {
    const t = setTimeout(load, account ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, account]);

  useEffect(() => { setPage(1); }, [direction, type, account, from, to]);

  const sumFor = (dir: string, cur: string) => totals[`${dir}_${cur}`]?.amount || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const exportUrl = `/api/history/export.csv?${buildParams(filters)}`;

  const cards = [
    { label: 'Diamonds in', value: sumFor('IN', 'DIAMONDS'), tone: 'text-emerald-600', icon: ArrowDownLeft },
    { label: 'Diamonds out', value: sumFor('OUT', 'DIAMONDS'), tone: 'text-rose-600', icon: ArrowUpRight },
    { label: 'Beans in', value: sumFor('IN', 'BEANS'), tone: 'text-emerald-600', icon: ArrowDownLeft },
    { label: 'Beans out', value: sumFor('OUT', 'BEANS'), tone: 'text-rose-600', icon: ArrowUpRight },
  ];

  const inputCls = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">History — In / Out</h2>
          <p className="text-sm text-slate-500">Every diamond and bean coming in or going out, lottery wins and participation, stored in MariaDB.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <a href={exportUrl} className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500">
            <Download className="h-4 w-4" /> Export CSV
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              {c.label}
              <c.icon className={`h-4 w-4 ${c.tone}`} />
            </div>
            <div className={`mt-2 text-2xl font-bold tabular-nums ${c.tone}`}>{c.value.toLocaleString()}</div>
          </div>
        ))}
      </div>

      {intel && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide text-indigo-900">Fan Lottery Reward Intelligence</h3>
              <p className="text-xs text-slate-600">Reconciled from MariaDB participation_rooms, participation_attempts, lottery_results & verified wallet deltas.</p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-indigo-700 border border-indigo-200">
              Wallet Snapshot: {intel.walletSnapshot?.totalDiamonds?.toLocaleString() ?? 0} Diamonds ({intel.walletSnapshot?.accountsWithDiamonds ?? 0} accounts)
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ['Unique Lotteries', intel.totalUniqueLotteries?.toLocaleString() ?? '0'],
              ['Condition Acks', intel.conditionAcknowledgments?.toLocaleString() ?? '0'],
              ['Entry Coverage', `${Math.round((intel.entryVerificationCoverage || 0) * 100)}%`],
              ['Verified Wins', intel.verifiedWins?.toLocaleString() ?? '0'],
              ['Verified Losses', intel.verifiedLosses?.toLocaleString() ?? '0'],
              ['Results Unavailable', intel.resultsUnavailable?.toLocaleString() ?? '0'],
              ['Observed Win Rate', intel.observedWinRate === null ? 'UNAVAILABLE' : `${(intel.observedWinRate * 100).toFixed(2)}%`],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</div>
                <div className="mt-1 text-base font-bold tabular-nums text-slate-900">{v}</div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <strong>Data-Coverage & Statistical Note:</strong> {intel.dataCoverageLimitation}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex rounded-lg border border-slate-200 p-0.5">
          {[['all', 'All'], ['IN', 'In'], ['OUT', 'Out'], ['INFO', 'Activity']].map(([v, l]) => (
            <button key={v} onClick={() => setDirection(v)}
              className={`h-9 rounded-md px-3 text-sm font-semibold ${direction === v ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
              {l}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-500">Type
          <select value={type} onChange={(e) => setType(e.target.value)} className={inputCls}>
            <option value="">All types</option>
            {types.map((t) => <option key={t} value={t}>{TYPE_LABELS[t] || t}</option>)}
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-slate-500" style={{ minWidth: 200 }}>Account
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="BIGO ID, nickname or account id" className={`${inputCls} w-full pl-9`} />
          </div>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-500">From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-500">To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error && <div className="border-b border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Balance after</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && !loading && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  <Activity className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                  No history for these filters yet. Balance changes are recorded every minute.
                </td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{new Date(r.time).toLocaleString()}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      r.direction === 'IN' ? 'bg-emerald-50 text-emerald-700' : r.direction === 'OUT' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                      {r.direction === 'IN' ? <ArrowDownLeft className="h-3 w-3" /> : r.direction === 'OUT' ? <ArrowUpRight className="h-3 w-3" /> : <Activity className="h-3 w-3" />}
                      {r.direction === 'INFO' ? 'Activity' : r.direction === 'IN' ? 'In' : 'Out'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{TYPE_LABELS[r.type] || r.type}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-800">{r.nickname || '—'}</div>
                    {r.bigoId && <div className="font-mono text-xs text-slate-500" dir="ltr">{r.bigoId}</div>}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums ${r.direction === 'IN' ? 'text-emerald-600' : r.direction === 'OUT' ? 'text-rose-600' : 'text-slate-700'}`}>
                    {r.direction === 'IN' ? '+' : r.direction === 'OUT' ? '−' : ''}{r.amount.toLocaleString()} {r.currency ? <span className="text-xs font-medium text-slate-500">{r.currency === 'DIAMONDS' ? 'diamonds' : r.currency === 'BEANS' ? 'beans' : r.currency}</span> : null}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{r.balanceAfter === null ? '—' : r.balanceAfter.toLocaleString()}</td>
                  <td className="max-w-md px-4 py-2.5 text-slate-600">{r.description || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
          <span>{total.toLocaleString()} records</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums">Page {page} / {pages}</span>
            <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
