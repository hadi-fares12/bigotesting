import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ChevronRight, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface ReasonGroup { resCode: string | null; reason: string | null; count: number }

interface RoomBreakdown {
  actId: string;
  roomId: string;
  broadcaster: string | null;
  condition: string | null;
  firstSeen: string;
  endsAt: string | null;
  active: boolean;
  validLinkdAccounts: number | null;
  recorded: number;
  entered: number;
  failed: number;
  skipped: number;
  notAttempted: number;
  noRecord: number | null;
  shortfall: number | null;
  underperforming: boolean;
  failedReasons: ReasonGroup[];
  skippedReasons: ReasonGroup[];
  notAttemptedReasons: ReasonGroup[];
}

function ReasonList({ title, items, tone }: { title: string; items: ReasonGroup[]; tone: string }) {
  if (!items.length) return null;
  return (
    <div>
      <div className={`mb-1 text-xs font-semibold uppercase tracking-wide ${tone}`}>{title}</div>
      <ul className="space-y-1">
        {items.map((r, i) => (
          <li key={i} className="flex items-start justify-between gap-3 text-sm text-slate-700">
            <span>{r.reason || 'No reason recorded'}{r.resCode ? <span className="ml-1 font-mono text-xs text-slate-500">(resCode {r.resCode})</span> : null}</span>
            <span className="font-semibold tabular-nums">{r.count.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ParticipationRoomsBreakdown() {
  const [rooms, setRooms] = useState<RoomBreakdown[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/participation/rooms?limit=50');
      const data = await res.json();
      if (!res.ok || data.success === false) throw new Error(data.message || `HTTP ${res.status}`);
      setRooms(data.rooms || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString() : '—');

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">Participation per room</h3>
          <p className="text-xs text-slate-500">Recorded per-account results from the participation engine. Rows in red: fewer accounts entered than valid (Linkd) accounts — or, for lotteries recorded before valid counts were tracked, than accounts attempted.</p>
        </div>
        <button onClick={load} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <div className="border-b border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-700">{error}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3"></th>
              <th className="px-4 py-3">Room / host</th>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3 text-right">Valid (Linkd)</th>
              <th className="px-4 py-3 text-right">Entered</th>
              <th className="px-4 py-3 text-right">Failed</th>
              <th className="px-4 py-3 text-right">Skipped</th>
              <th className="px-4 py-3 text-right">Not attempted</th>
              <th className="px-4 py-3 text-right">No record</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rooms.length === 0 && !loading && (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">No lottery participation recorded yet. Results are collected every 30 seconds.</td></tr>
            )}
            {rooms.map((r) => {
              const bad = r.underperforming;
              const isOpen = open === r.actId;
              return (
                <React.Fragment key={r.actId}>
                  <tr onClick={() => setOpen(isOpen ? null : r.actId)} className={`cursor-pointer ${bad ? 'bg-rose-50/70 hover:bg-rose-50' : 'hover:bg-slate-50'}`}>
                    <td className="px-4 py-2.5"><ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} /></td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2 font-medium text-slate-800">
                        {bad ? <AlertTriangle className="h-4 w-4 text-rose-600" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                        {r.broadcaster || 'Unknown host'}
                        {r.active && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">live</span>}
                      </div>
                      <div className="font-mono text-xs text-slate-500" dir="ltr">room {r.roomId} · {r.actId}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600">
                      <div>Seen {fmt(r.firstSeen)}</div>
                      <div>Ends {fmt(r.endsAt)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.validLinkdAccounts ?? '—'}</td>
                    <td className={`px-4 py-2.5 text-right font-bold tabular-nums ${bad ? 'text-rose-700' : 'text-emerald-700'}`}>{r.entered.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.failed.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.skipped.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.notAttempted.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.noRecord ?? '—'}</td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-slate-50/60">
                      <td></td>
                      <td colSpan={8} className="px-4 py-4">
                        <div className="grid gap-4 md:grid-cols-3">
                          <ReasonList title="Failed" items={r.failedReasons} tone="text-rose-600" />
                          <ReasonList title="Skipped" items={r.skippedReasons} tone="text-amber-600" />
                          <ReasonList title="Not attempted" items={r.notAttemptedReasons} tone="text-slate-500" />
                          {!r.failedReasons.length && !r.skippedReasons.length && !r.notAttemptedReasons.length && (
                            <div className="text-sm text-slate-600">Every recorded account entered this lottery.</div>
                          )}
                        </div>
                        {r.condition && <div className="mt-3 text-xs text-slate-500">Condition: {r.condition}</div>}
                        {r.noRecord ? <div className="mt-1 text-xs text-slate-500">{r.noRecord} valid accounts have no result recorded for this lottery (not assigned to this room).</div> : null}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
