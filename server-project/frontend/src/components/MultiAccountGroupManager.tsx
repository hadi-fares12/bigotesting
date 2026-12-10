import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Shield,
  ShieldAlert,
  ShieldCheck,
  FolderPlus,
  Tag,
  Search,
  Filter,
  RefreshCw,
  Play,
  Pause,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  FileText,
  Activity,
  Database,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  UserX,
  ExternalLink,
  Plus
} from 'lucide-react';
import { BigoAccount, AccountGroup, PaginatedAccountsResponse } from '../types';

interface MultiAccountGroupManagerProps {
  lightMode?: boolean;
}

export default function MultiAccountGroupManager({ lightMode = false }: MultiAccountGroupManagerProps) {
  // State
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [paginatedData, setPaginatedData] = useState<PaginatedAccountsResponse>({
    total: 0,
    page: 1,
    limit: 50,
    totalPages: 1,
    accounts: [],
    statusBreakdown: {},
    groupBreakdown: {}
  });

  const [loading, setLoading] = useState<boolean>(false);
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tagQuery, setTagQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  // Selection & Bulk Actions
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(new Set());
  const [targetAssignGroupId, setTargetAssignGroupId] = useState<string>('');
  const [bulkTagInput, setBulkTagInput] = useState<string>('');

  // Modals & Drawers
  const [showCreateGroupModal, setShowCreateGroupModal] = useState<boolean>(false);
  const [newGroupName, setNewGroupName] = useState<string>('');
  const [newGroupDesc, setNewGroupDesc] = useState<string>('');

  const [showSeedModal, setShowSeedModal] = useState<boolean>(false);
  const [seedCount, setSeedCount] = useState<number>(1000);
  const [seedResult, setSeedResult] = useState<{ durationMs: number; seeded: number; total: number } | null>(null);

  const [activeAuditAccount, setActiveAuditAccount] = useState<BigoAccount | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [apiLatencyMs, setApiLatencyMs] = useState<number>(0);

  // Load Groups
  const loadGroups = useCallback(async () => {
    try {
      const res = await fetch('/api/groups');
      const data = await res.json();
      if (data.success && Array.isArray(data.groups)) {
        setGroups(data.groups);
      }
    } catch (err: any) {
      console.error('Failed to load groups:', err);
    }
  }, []);

  // Load Paginated Accounts
  const loadAccounts = useCallback(async () => {
    setLoading(true);
    const start = performance.now();
    try {
      const params = new URLSearchParams();
      params.set('page', String(currentPage));
      params.set('limit', String(pageSize));
      if (selectedGroupFilter) params.set('groupId', selectedGroupFilter);
      if (selectedStatusFilter) params.set('status', selectedStatusFilter);
      if (searchQuery) params.set('search', searchQuery);
      if (tagQuery) params.set('tag', tagQuery);

      const res = await fetch(`/api/accounts/paginated?${params.toString()}`);
      const data = await res.json();
      setApiLatencyMs(Math.round(performance.now() - start));

      if (data.success) {
        setPaginatedData({
          total: data.total || 0,
          page: data.page || 1,
          limit: data.limit || pageSize,
          totalPages: data.totalPages || 1,
          accounts: data.accounts || [],
          statusBreakdown: data.statusBreakdown || {},
          groupBreakdown: data.groupBreakdown || {}
        });
      }
    } catch (err: any) {
      console.error('Failed to load paginated accounts:', err);
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, selectedGroupFilter, selectedStatusFilter, searchQuery, tagQuery]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const showFeedback = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Group Handlers
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newGroupName, description: newGroupDesc })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Created group: ${newGroupName}`);
        setNewGroupName('');
        setNewGroupDesc('');
        setShowCreateGroupModal(false);
        loadGroups();
      } else {
        showFeedback(data.error || data.message || 'Failed to create group');
      }
    } catch (err: any) {
      showFeedback(`Error creating group: ${err.message}`);
    }
  };

  const handleTogglePause = async (group: AccountGroup) => {
    try {
      const res = await fetch(`/api/groups/${group.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaused: !group.isPaused })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Group ${group.name} is now ${!group.isPaused ? 'PAUSED' : 'ACTIVE'}`);
        loadGroups();
      } else {
        showFeedback(data.error || data.message || 'Failed to update group');
      }
    } catch (err: any) {
      showFeedback(`Error updating group: ${err.message}`);
    }
  };

  const handleDeleteGroup = async (group: AccountGroup) => {
    if (!window.confirm(`Delete group "${group.name}"? Members will be safely reassigned to GROUP E (INACTIVE).`)) return;
    try {
      const res = await fetch(`/api/groups/${group.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Group deleted. Accounts safely relocated.`);
        if (selectedGroupFilter === group.id) setSelectedGroupFilter('');
        loadGroups();
        loadAccounts();
      } else {
        showFeedback(data.error || data.message || 'Failed to delete group');
      }
    } catch (err: any) {
      showFeedback(`Error deleting group: ${err.message}`);
    }
  };

  const handleExportGroup = async (groupId: string) => {
    try {
      const res = await fetch(`/api/groups/${groupId}/export`);
      const data = await res.json();
      if (data.success) {
        const blob = new Blob([JSON.stringify(data.report, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Group_Audit_${groupId}_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showFeedback(`Exported safe audit report for group ${groupId}`);
      } else {
        showFeedback(data.error || data.message || 'Export failed');
      }
    } catch (err: any) {
      showFeedback(`Export failed: ${err.message}`);
    }
  };

  // Bulk Handlers
  const handleSelectAllOnPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const ids = new Set(selectedAccountIds);
      paginatedData.accounts.forEach(a => ids.add(a.id));
      setSelectedAccountIds(ids);
    } else {
      const ids = new Set(selectedAccountIds);
      paginatedData.accounts.forEach(a => ids.delete(a.id));
      setSelectedAccountIds(ids);
    }
  };

  const handleToggleAccountSelect = (id: string) => {
    const ids = new Set(selectedAccountIds);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    setSelectedAccountIds(ids);
  };

  const handleAssignSelectedToGroup = async () => {
    if (!targetAssignGroupId || selectedAccountIds.size === 0) return;
    try {
      const res = await fetch(`/api/groups/${targetAssignGroupId}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: Array.from(selectedAccountIds) })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(data.message);
        setSelectedAccountIds(new Set());
        loadGroups();
        loadAccounts();
      } else {
        showFeedback(data.error || data.message || 'Assign failed');
      }
    } catch (err: any) {
      showFeedback(`Assign failed: ${err.message}`);
    }
  };

  const handleBulkTag = async () => {
    if (!bulkTagInput.trim() || selectedAccountIds.size === 0) return;
    const tags = bulkTagInput.split(',').map(t => t.trim()).filter(Boolean);
    try {
      const res = await fetch('/api/accounts/bulk-tag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: Array.from(selectedAccountIds), tags })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Tagged ${data.updatedCount} accounts.`);
        setBulkTagInput('');
        loadAccounts();
      } else {
        showFeedback(data.error || data.message || 'Bulk tag failed');
      }
    } catch (err: any) {
      showFeedback(`Bulk tag failed: ${err.message}`);
    }
  };

  // Benchmark Scale Seeding
  const handleSeedBenchmark = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts/scale-seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: seedCount })
      });
      const data = await res.json();
      if (data.success) {
        setSeedResult({ durationMs: data.durationMs, seeded: data.seeded, total: data.total });
        showFeedback(`Seeded ${data.seeded} synthetic benchmark accounts in ${data.durationMs}ms.`);
        loadGroups();
        loadAccounts();
      } else {
        // Previously silent: e.g. the backend returns 403 PRODUCTION_SEED_BLOCKED when
        // ALLOW_SCALE_SEED isn't set, and the button just reverted with no explanation.
        showFeedback(data.message || data.error || 'Seed failed');
      }
    } catch (err: any) {
      showFeedback(`Seed failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleClearSynthetic = async () => {
    if (!window.confirm('Purge all synthetic scale benchmark records? Real accounts will be strictly preserved.')) return;
    setLoading(true);
    try {
      const res = await fetch('/api/accounts/clear-synthetic', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Synthetic records purged. Real accounts: ${data.remaining}`);
        setSeedResult(null);
        loadGroups();
        loadAccounts();
      }
    } catch (err: any) {
      showFeedback(`Clear failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Status Badge Helper
  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'SESSION_VERIFIED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">SESSION_VERIFIED</span>;
      case 'AUTHENTICATED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-green-500/20 text-green-400 border border-green-500/30">AUTHENTICATED</span>;
      case 'LIMITED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">LIMITED</span>;
      case 'REAUTH_REQUIRED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-orange-500/20 text-orange-400 border border-orange-500/30">REAUTH_REQUIRED</span>;
      case 'EXPIRED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-rose-500/20 text-rose-400 border border-rose-500/30">EXPIRED</span>;
      case 'REVOKED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-600/30 text-red-300 border border-red-500/40">REVOKED</span>;
      case 'REGISTERED':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-blue-500/20 text-blue-400 border border-blue-500/30">REGISTERED</span>;
      case 'INVALID':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-500/20 text-red-400 border border-red-500/30">INVALID</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-slate-500/20 text-slate-400 border border-slate-500/30">UNVERIFIED</span>;
    }
  };

  const bgCard = lightMode ? 'bg-white border-slate-200 text-slate-800' : 'bg-slate-900 border-slate-800 text-slate-100';
  const bgSub = lightMode ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800/80';
  const textMuted = lightMode ? 'text-slate-500' : 'text-slate-400';

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className={`p-6 rounded-2xl border ${bgCard} shadow-sm`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 text-indigo-400">
                <Layers className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">MULTI-ACCOUNT GROUP MANAGER</h1>
                <p className={`text-sm ${textMuted} mt-0.5`}>
                  V126 Enterprise Account Registry • Scalable to 100,000 Records • Real Session Validation & Group Governance
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowCreateGroupModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors shadow-sm"
            >
              <FolderPlus className="w-4 h-4" />
              Create Group
            </button>
            <button
              onClick={handleClearSynthetic}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
              title="Purge synthetic scale test records"
            >
              <Trash2 className="w-4 h-4" />
              Clear Synthetic
            </button>
            <button
              onClick={() => { loadGroups(); loadAccounts(); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {actionNotice && (
          <div className="mt-4 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-sm flex items-center justify-between">
            <span>{actionNotice}</span>
            <button onClick={() => setActionNotice(null)} className="text-xs hover:underline">Dismiss</button>
          </div>
        )}

        {/* Quick Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-6">
          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>Total Accounts</span>
            <div className="text-2xl font-bold mt-1 text-slate-100">{paginatedData.total.toLocaleString()}</div>
            <span className="text-[11px] text-emerald-400">Registry Indexed</span>
          </div>

          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>Session Verified</span>
            <div className="text-2xl font-bold mt-1 text-emerald-400">
              {(paginatedData.statusBreakdown['SESSION_VERIFIED'] || 0).toLocaleString()}
            </div>
            <span className="text-[11px] text-emerald-400/80">Active Mobile Linkd</span>
          </div>

          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>Authenticated</span>
            <div className="text-2xl font-bold mt-1 text-green-400">
              {(paginatedData.statusBreakdown['AUTHENTICATED'] || 0).toLocaleString()}
            </div>
            <span className="text-[11px] text-green-400/80">Auth Valid</span>
          </div>

          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>Limited</span>
            <div className="text-2xl font-bold mt-1 text-amber-400">
              {(paginatedData.statusBreakdown['LIMITED'] || 0).toLocaleString()}
            </div>
            <span className="text-[11px] text-amber-400/80">LBS / Web Only</span>
          </div>

          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>Reauth Required</span>
            <div className="text-2xl font-bold mt-1 text-orange-400">
              {(paginatedData.statusBreakdown['REAUTH_REQUIRED'] || 0).toLocaleString()}
            </div>
            <span className="text-[11px] text-orange-400/80">Expired Token / PIN</span>
          </div>

          <div className={`p-3.5 rounded-xl border ${bgSub}`}>
            <span className={`text-xs uppercase font-medium ${textMuted}`}>API Latency</span>
            <div className="text-2xl font-bold mt-1 text-indigo-400">{apiLatencyMs}ms</div>
            <span className="text-[11px] text-indigo-400/80">Server-Side Query</span>
          </div>
        </div>
      </div>

      {/* Groups Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold tracking-tight">Administrative Account Groups</h2>
          <span className={`text-xs ${textMuted}`}>{groups.length} Groups Configured</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map(group => {
            const isSelected = selectedGroupFilter === group.id;
            return (
              <div
                key={group.id}
                className={`p-5 rounded-2xl border transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-500/10 shadow-lg'
                    : `${bgCard} hover:border-slate-700`
                }`}
                onClick={() => setSelectedGroupFilter(isSelected ? '' : group.id)}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-indigo-400">
                      {group.id.toUpperCase()}
                    </span>
                    <h3 className="font-bold text-base mt-0.5">{group.name}</h3>
                  </div>
                  {group.isPaused ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                      <Pause className="w-3 h-3" /> PAUSED
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      <Play className="w-3 h-3" /> ACTIVE
                    </span>
                  )}
                </div>

                <p className={`text-xs ${textMuted} mt-2 line-clamp-2`}>{group.description}</p>

                <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-800/80 text-xs">
                  <div>
                    <span className={textMuted}>Total: </span>
                    <span className="font-bold text-slate-100">{group.accountCount.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className={textMuted}>Verified Sess: </span>
                    <span className="font-bold text-emerald-400">{(group.verifiedSessionCount ?? group.activeCount).toLocaleString()}</span>
                  </div>
                  <div>
                    <span className={textMuted}>Linkd Conn: </span>
                    <span className="font-bold text-indigo-400">{(group.connectedLinkdCount ?? group.activeCount).toLocaleString()}</span>
                  </div>
                  <div>
                    <span className={textMuted}>Disconnected: </span>
                    <span className="font-bold text-slate-300">{(group.disconnectedCount ?? (group.accountCount - group.activeCount)).toLocaleString()}</span>
                  </div>
                  <div>
                    <span className={textMuted}>Reauth Req: </span>
                    <span className="font-bold text-orange-400">{(group.reauthRequiredCount ?? group.reauthCount).toLocaleString()}</span>
                  </div>
                  <div>
                    <span className={textMuted}>Restricted: </span>
                    <span className="font-bold text-rose-400">{(group.restrictedCount ?? 0).toLocaleString()}</span>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                  <span>Unknown: {(group.unknownCount ?? 0).toLocaleString()}</span>
                  <span>Updated: {group.lastSuccessfulHealthUpdate ? new Date(group.lastSuccessfulHealthUpdate).toLocaleTimeString() : 'Live'}</span>
                </div>

                <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-slate-800/80" onClick={e => e.stopPropagation()}>
                  <button
                    onClick={() => handleTogglePause(group)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1"
                    title={group.isPaused ? 'Resume administrative jobs' : 'Pause administrative jobs'}
                  >
                    {group.isPaused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
                    <span>{group.isPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    onClick={() => handleExportGroup(group.id)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1"
                    title="Export safe audit report"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Audit</span>
                  </button>
                  {!group.id.startsWith('grp_') && (
                    <button
                      onClick={() => handleDeleteGroup(group)}
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs"
                      title="Archive group"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Account Registry & Search Section */}
      <div className={`p-6 rounded-2xl border ${bgCard} shadow-sm`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-5">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Enterprise Account Registry</h2>
            <p className={`text-xs ${textMuted} mt-0.5`}>
              Server-side indexed search • Showing {paginatedData.accounts.length} of {paginatedData.total.toLocaleString()} records
            </p>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className={`w-4 h-4 absolute left-3 top-2.5 ${textMuted}`} />
              <input
                type="text"
                placeholder="Search UID, ID, Name..."
                value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                className={`pl-9 pr-3 py-1.5 rounded-xl border text-sm w-48 sm:w-64 focus:outline-none focus:border-indigo-500 ${bgSub}`}
              />
            </div>

            <select
              value={selectedStatusFilter}
              onChange={e => { setSelectedStatusFilter(e.target.value); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${bgSub}`}
            >
              <option value="">All Statuses</option>
              <option value="SESSION_VERIFIED">SESSION_VERIFIED</option>
              <option value="AUTHENTICATED">AUTHENTICATED</option>
              <option value="LIMITED">LIMITED</option>
              <option value="REAUTH_REQUIRED">REAUTH_REQUIRED</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="REGISTERED">REGISTERED</option>
              <option value="UNVERIFIED">UNVERIFIED</option>
              <option value="REVOKED">REVOKED</option>
            </select>

            <select
              value={selectedGroupFilter}
              onChange={e => { setSelectedGroupFilter(e.target.value); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${bgSub}`}
            >
              <option value="">All Groups</option>
              {groups.map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>

            <select
              value={pageSize}
              onChange={e => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${bgSub}`}
            >
              <option value="25">25 / page</option>
              <option value="50">50 / page</option>
              <option value="100">100 / page</option>
            </select>
          </div>
        </div>

        {/* Bulk Action Bar */}
        {selectedAccountIds.size > 0 && (
          <div className="mb-4 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-indigo-300">
                {selectedAccountIds.size} accounts selected
              </span>
              <button
                onClick={() => setSelectedAccountIds(new Set())}
                className="text-xs text-slate-400 hover:text-ink underline ml-2"
              >
                Clear Selection
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={targetAssignGroupId}
                onChange={e => setTargetAssignGroupId(e.target.value)}
                className={`px-2.5 py-1 rounded-lg border text-xs focus:outline-none focus:border-indigo-500 ${bgSub}`}
              >
                <option value="">Assign to Group...</option>
                {groups.map(g => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
              <button
                onClick={handleAssignSelectedToGroup}
                disabled={!targetAssignGroupId}
                className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
              >
                Assign
              </button>

              <div className="h-4 w-px bg-slate-700 mx-1" />

              <input
                type="text"
                placeholder="tag1, tag2..."
                value={bulkTagInput}
                onChange={e => setBulkTagInput(e.target.value)}
                className={`px-2.5 py-1 rounded-lg border text-xs w-28 focus:outline-none focus:border-indigo-500 ${bgSub}`}
              />
              <button
                onClick={handleBulkTag}
                disabled={!bulkTagInput.trim()}
                className="px-3 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium disabled:opacity-50"
              >
                Tag
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className={`border-b border-slate-800 ${bgSub} text-xs font-semibold uppercase ${textMuted}`}>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    onChange={handleSelectAllOnPage}
                    checked={
                      paginatedData.accounts.length > 0 &&
                      paginatedData.accounts.every(a => selectedAccountIds.has(a.id))
                    }
                    className="rounded border-slate-700"
                  />
                </th>
                <th className="p-3">Identity & UID</th>
                <th className="p-3">Canonical Status</th>
                <th className="p-3">Assigned Group</th>
                <th className="p-3">Capabilities</th>
                <th className="p-3">Session Expiry</th>
                <th className="p-3">Tags</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`macct-skel-${i}`}>
                    <td colSpan={8} className="p-3">
                      <div className="ds-skeleton h-6 w-full" style={{ opacity: 1 - i * 0.1 }} />
                    </td>
                  </tr>
                ))
              ) : paginatedData.accounts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    No accounts match the current filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedData.accounts.map(acc => {
                  const isChecked = selectedAccountIds.has(acc.id);
                  const isLinkd = acc.linkdAuthenticated;
                  return (
                    <tr
                      key={acc.id}
                      className={`hover:bg-slate-800/40 transition-colors ${isChecked ? 'bg-indigo-500/5' : ''}`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleAccountSelect(acc.id)}
                          className="rounded border-slate-700"
                        />
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={acc.avatarUrl || '/logo.png'}
                            alt=""
                            className="w-8 h-8 rounded-full border border-slate-700 bg-slate-800 object-cover"
                            onError={e => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                          <div>
                            <div className="font-medium text-slate-200">
                              {acc.displayName || acc.serverVerifiedNickname || 'User'}
                            </div>
                            <div className="text-xs text-slate-400 flex items-center gap-1">
                              <span>UID: {acc.bigoId || acc.serverVerifiedBigoId || 'Unverified'}</span>
                              <span className="text-slate-600">•</span>
                              <span className="text-[11px] text-slate-500 font-mono">{acc.id}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-col gap-1">
                          {getStatusBadge(acc.canonicalStatus)}
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                              acc.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40' :
                              acc.authenticationSessionStatus === 'EXPIRING' ? 'bg-amber-950 text-amber-300 border border-amber-500/40' :
                              acc.authenticationSessionStatus === 'SESSION_RESTORED_UNVERIFIED' ? 'bg-yellow-950 text-yellow-300 border border-yellow-500/40' :
                              'bg-rose-950 text-rose-300 border border-rose-500/40'
                            }`}>
                              SESS: {acc.authenticationSessionStatus || (isLinkd ? 'AUTHENTICATED_VERIFIED' : 'REAUTH_REQUIRED')}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                              acc.linkdConnectionStatus === 'CONNECTED_VERIFIED' ? 'bg-indigo-950 text-indigo-300 border border-indigo-500/40' :
                              acc.linkdConnectionStatus === 'NOT_STARTED' ? 'bg-slate-800 text-slate-400 border border-slate-700' :
                              acc.linkdConnectionStatus === 'NOT_CONNECTED_SINCE_RESTART' ? 'bg-slate-800 text-yellow-300 border border-yellow-600/40' :
                              'bg-orange-950 text-orange-300 border border-orange-500/40'
                            }`}>
                              LINKD: {acc.linkdConnectionStatus || (isLinkd ? 'CONNECTED_VERIFIED' : 'DISCONNECTED')}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="text-xs font-medium text-slate-300">
                          {acc.groupName || 'Unassigned'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              isLinkd ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-500'
                            }`}
                            title="Mobile Linkd Room Socket"
                          >
                            ROOM
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              acc.lotteryDirectoryAuthorized !== false && isLinkd ? 'bg-purple-500/10 text-purple-400' : 'bg-slate-800 text-slate-500'
                            }`}
                            title="Fan Lottery Claim RPC"
                          >
                            LOTTERY
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              acc.diamonds !== null && acc.diamonds !== undefined ? 'bg-amber-500/10 text-amber-400' : 'bg-slate-800 text-slate-500'
                            }`}
                            title="Diamond Wallet"
                          >
                            {typeof acc.diamonds === 'number' ? `${acc.diamonds}💎` : 'WALLET'}
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-xs text-slate-400">
                        {acc.sessionExpiresAt ? (
                          <span>{new Date(acc.sessionExpiresAt).toLocaleString()}</span>
                        ) : (
                          <span className="text-slate-500">No Expiration Data</span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          {(acc.tags || []).slice(0, 3).map((t, idx) => (
                            <span key={idx} className="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300">
                              {t}
                            </span>
                          ))}
                          {(acc.tags || []).length > 3 && (
                            <span className="text-[10px] text-slate-500">+{acc.tags!.length - 3}</span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => setActiveAuditAccount(acc)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Audit</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 text-xs text-slate-400">
          <div>
            Page {paginatedData.page} of {paginatedData.totalPages} • Total: {paginatedData.total.toLocaleString()} records
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage <= 1 || loading}
              className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-medium text-slate-200">
              {currentPage} / {paginatedData.totalPages}
            </span>
            <button
              onClick={() => setCurrentPage(p => Math.min(paginatedData.totalPages, p + 1))}
              disabled={currentPage >= paginatedData.totalPages || loading}
              className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Create Group Modal */}
      {showCreateGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={`p-6 rounded-2xl border ${bgCard} max-w-md w-full shadow-2xl`}>
            <h3 className="text-lg font-bold">Create New Account Group</h3>
            <p className={`text-xs ${textMuted} mt-1`}>
              Define an administrative collection for policy governance and reporting.
            </p>

            <form onSubmit={handleCreateGroup} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. GROUP G — SPECIAL CAMPAIGN"
                  value={newGroupName}
                  onChange={e => setNewGroupName(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${bgSub}`}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  placeholder="Purpose and operational bounds for this account group..."
                  value={newGroupDesc}
                  onChange={e => setNewGroupDesc(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${bgSub}`}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateGroupModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium"
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Scale Benchmark Seeding Modal */}
      {showSeedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={`p-6 rounded-2xl border ${bgCard} max-w-lg w-full shadow-2xl`}>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold">100,000 Scale Benchmark Harness</h3>
                <p className={`text-xs ${textMuted}`}>Test registry pagination, search indexing & latency under load.</p>
              </div>
            </div>

            <div className="mt-4 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-1">
              <div className="font-semibold text-purple-300">Phase 2 Compliance:</div>
              <div>• Generates synthetic test records with indexed UIDs and status partitions.</div>
              <div>• Never fabricates live room presence or fake upstream lottery wins.</div>
              <div>• Can be completely purged with one click via "Clear Synthetic".</div>
            </div>

            <div className="mt-5 space-y-3">
              <label className="block text-xs font-medium text-slate-300">Select Target Registry Size</label>
              <div className="grid grid-cols-3 gap-2">
                {[100, 1000, 10000, 50000, 100000].map(cnt => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setSeedCount(cnt)}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                      seedCount === cnt
                        ? 'border-purple-500 bg-purple-500/20 text-purple-300 shadow-sm'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    {cnt.toLocaleString()} Records
                  </button>
                ))}
              </div>
            </div>

            {seedResult && (
              <div className="mt-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
                Seeded {seedResult.seeded.toLocaleString()} accounts in {seedResult.durationMs}ms! Total registry is now {seedResult.total.toLocaleString()} records.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 mt-6 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowSeedModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 text-sm font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSeedBenchmark}
                disabled={loading}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium disabled:opacity-50"
              >
                {loading ? 'Seeding Benchmark...' : `Seed ${seedCount.toLocaleString()} Accounts`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Audit Log Modal */}
      {activeAuditAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={`p-6 rounded-2xl border ${bgCard} max-w-xl w-full shadow-2xl`}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold">Account Audit & Provenance</h3>
                <p className={`text-xs ${textMuted} mt-0.5`}>
                  UID: {activeAuditAccount.bigoId} • ID: {activeAuditAccount.id}
                </p>
              </div>
              <button
                onClick={() => setActiveAuditAccount(null)}
                className="text-slate-400 hover:text-ink text-lg font-bold px-2"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className={`p-3 rounded-xl border ${bgSub} grid grid-cols-2 gap-2 text-xs`}>
                <div>
                  <span className={textMuted}>Canonical Status: </span>
                  <span className="font-semibold">{activeAuditAccount.canonicalStatus}</span>
                </div>
                <div>
                  <span className={textMuted}>Assigned Group: </span>
                  <span className="font-semibold">{activeAuditAccount.groupName || 'Unassigned'}</span>
                </div>
                <div>
                  <span className={textMuted}>Source: </span>
                  <span className="font-semibold font-mono text-[11px]">{activeAuditAccount.source || 'UNKNOWN'}</span>
                </div>
                <div>
                  <span className={textMuted}>Last Verified: </span>
                  <span className="font-semibold">{activeAuditAccount.lastVerifiedAt ? new Date(activeAuditAccount.lastVerifiedAt).toLocaleString() : 'Never'}</span>
                </div>
              </div>

              <div className="text-xs font-semibold text-slate-300 pt-1">Audit Trail History:</div>
              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {(activeAuditAccount.auditLog || []).length === 0 ? (
                  <div className="p-4 text-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl">
                    No administrative audit events recorded yet for this account.
                  </div>
                ) : (
                  (activeAuditAccount.auditLog || []).map((entry, idx) => (
                    <div key={idx} className={`p-2.5 rounded-xl border ${bgSub} text-xs space-y-0.5`}>
                      <div className="flex items-center justify-between text-slate-400 text-[11px]">
                        <span className="font-semibold text-indigo-400">{entry.action}</span>
                        <span>{new Date(entry.timestamp).toLocaleString()}</span>
                      </div>
                      <div className="text-slate-200">{entry.details}</div>
                      <div className="text-[10px] text-slate-500 font-mono">Actor: {entry.actor}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end mt-5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setActiveAuditAccount(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium"
              >
                Close Audit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
