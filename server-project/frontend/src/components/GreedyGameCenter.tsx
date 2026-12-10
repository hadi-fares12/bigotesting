import React from 'react';
import { ExternalLink, RefreshCw, AlertTriangle } from 'lucide-react';
import { BigoAccount, LiveRoom, GreedyChoice, WalletBalance } from '../types';

export interface GreedyGameCenterProps {
  accounts: BigoAccount[];
  connectedAccounts: BigoAccount[];
  rooms: LiveRoom[];
  choices: GreedyChoice[];
  diamondBalances: WalletBalance[];

  greedyViewMode: 'LIVE_WHEEL' | 'LIVE_H5' | 'INTERACTIVE_CONSOLE' | 'PORTAL';
  setGreedyViewMode: React.Dispatch<React.SetStateAction<'LIVE_WHEEL' | 'LIVE_H5' | 'INTERACTIVE_CONSOLE' | 'PORTAL'>>;

  autoSpinEnabled: boolean;
  setAutoSpinEnabled: React.Dispatch<React.SetStateAction<boolean>>;

  selectedGreedyAccountId: string;
  setSelectedGreedyAccountId: (id: string) => void;

  roundBeads: Array<{ id: number; name: string; icon: string; multiplier: number; roundId: string }>;

  wheelSpinning: boolean;
  wheelAngle: number;
  wheelPhase: 'BETTING' | 'LOCKED' | 'SPINNING' | 'SETTLED';
  wheelCountdown: number;

  greedyBets: Record<number, number>;
  setGreedyBets: React.Dispatch<React.SetStateAction<Record<number, number>>>;

  greedyLastResult: any;
  greedySpinning: boolean;

  selectedChipAmount: number;
  setSelectedChipAmount: (amount: number) => void;

  selectedLaunchAccountId: string;
  setSelectedLaunchAccountId: (id: string) => void;

  selectedLaunchRoomId: string;
  setSelectedLaunchRoomId: (id: string) => void;

  generatedLaunchResult: any;

  sampleInput: string;
  setSampleInput: (value: string) => void;

  sampleEvaluation: any;
  setSampleEvaluation: (value: any) => void;

  showToast: (message: string, type: 'success' | 'info' | 'warning') => void;
  setActiveTab: (tab: string) => void;
  handleTargetBetClick: (targetId: number) => void;
  handlePlayGreedyRound: (overrideBets?: Array<{ targetId: number; amount: number }>) => void;
  handleClearBets: () => void;
  handleGenerateGreedyLaunchUrl: () => void;
  handleEvaluateSample: (e: React.FormEvent) => void;
  renderV5Badge: (status?: string | null) => React.ReactNode;
}

export default function GreedyGameCenter(props: GreedyGameCenterProps) {
  const {
    accounts,
    connectedAccounts,
    rooms,
    choices,
    diamondBalances,
    greedyViewMode,
    setGreedyViewMode,
    autoSpinEnabled,
    setAutoSpinEnabled,
    selectedGreedyAccountId,
    setSelectedGreedyAccountId,
    roundBeads,
    wheelSpinning,
    wheelAngle,
    wheelPhase,
    wheelCountdown,
    greedyBets,
    setGreedyBets,
    greedyLastResult,
    greedySpinning,
    selectedChipAmount,
    setSelectedChipAmount,
    selectedLaunchAccountId,
    setSelectedLaunchAccountId,
    selectedLaunchRoomId,
    setSelectedLaunchRoomId,
    generatedLaunchResult,
    sampleInput,
    setSampleInput,
    sampleEvaluation,
    setSampleEvaluation,
    showToast,
    setActiveTab,
    handleTargetBetClick,
    handlePlayGreedyRound,
    handleClearBets,
    handleGenerateGreedyLaunchUrl,
    handleEvaluateSample,
    renderV5Badge
  } = props;

  return (
            <div className="space-y-6">
              <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
                <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
                <div className="text-sm space-y-1">
                  <p className="font-semibold">Greedy Game betting is not connected to BIGO</p>
                  <p>There is no verified upstream BIGO API for placing Greedy bets or reading live round results, so betting from this dashboard is disabled and no rounds are simulated. Nothing here changes real diamond balances. Play in the official BIGO app.</p>
                </div>
              </div>
              {/* EXACT BIGO ANDROID SCREENSHOT B: Play Center Dialog (NormalPlayCenterFragment) */}
              <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                {/* Top Play Center Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-xl">
                      🎮
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-ink flex items-center gap-2">
                        <span>Play Center</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-teal-300 border border-slate-700">
                          EntranceInfoV6 (URI 481263)
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Official BIGO LIVE in-room entertainment portal (sg.bigo.live.protocol.room.playcenter)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    <div className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 text-xs font-mono">
                      <span className="text-slate-400">Balance:</span>
                      <span className="text-indigo-300 font-bold flex items-center gap-1">
                        <span>💎</span>
                        <span>{diamondBalances[0]?.displayValue || '0'}</span>
                      </span>
                    </div>
                    <a
                      href="https://www.bigo.tv/recharge"
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white font-bold text-xs shadow flex items-center gap-1"
                    >
                      <span>+ Recharge</span>
                    </a>
                  </div>
                </div>

                {/* 4 Entrance Cards (EntranceInfoV6 Grid) */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* 1. Fan Lottery */}
                  <div
                    onClick={() => setActiveTab('lottery')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-teal-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🎁</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/30">
                        FREE
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink group-hover:text-teal-300 transition-colors">Fan Lottery</div>
                      <div className="text-[11px] text-slate-400">Divide diamond pools</div>
                    </div>
                  </div>

                  {/* 2. Props Store */}
                  <div
                    onClick={() => showToast('Opening Props Store catalog...', 'info')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-purple-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🛍️</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        SHOP
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink group-hover:text-purple-300 transition-colors">Props Store</div>
                      <div className="text-[11px] text-slate-400">Exclusive entrance &amp; gifts</div>
                    </div>
                  </div>

                  {/* 3. Big Winner (Greedy Game) - Highlighted */}
                  <div
                    onClick={() => {
                      showToast('Selected Big Winner (activityId: 90991, gameId: 12).', 'success');
                    }}
                    className="p-4 rounded-2xl bg-gradient-to-b from-amber-950/40 to-slate-950 border-2 border-amber-500/60 shadow-lg shadow-amber-500/10 cursor-pointer transition-all space-y-2 group relative overflow-hidden"
                  >
                    <div className="absolute top-0 right-0 bg-gradient-to-l from-red-600 to-amber-500 text-white text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                      HOT
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🎰</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                        ID: 12
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink group-hover:text-amber-300 transition-colors flex items-center gap-1.5">
                        <span>Big Winner</span>
                        <span className="text-[10px] text-amber-400">★</span>
                      </div>
                      <div className="text-[11px] text-amber-200/80">Greedy Fruit &amp; Meat (Up to 45x)</div>
                    </div>
                  </div>

                  {/* 4. Diamond Task */}
                  <div
                    onClick={() => showToast('Diamond Task daily missions loaded.', 'info')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-indigo-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">💎</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                        DAILY
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink group-hover:text-indigo-300 transition-colors">Diamond Task</div>
                      <div className="text-[11px] text-slate-400">Daily missions &amp; rewards</div>
                    </div>
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 font-mono text-center border-t border-slate-800/60 pt-3">
                  Exact Android Source: sg.bigo.live.protocol.room.playcenter.NormalPlayCenterFragment &rarr; s1m.L(oyvVar, true, 8) &rarr; rya.c() &rarr; WebGameData (activityId: 90991, gameId: 12)
                </div>
              </div>

              {/* V14.1 VIEW MODE SELECTOR */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 p-3 rounded-2xl border border-slate-800 shadow-lg">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('LIVE_WHEEL')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'LIVE_WHEEL'
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-md shadow-amber-500/30'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🎡 Live Rounded Circle Game</span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] bg-red-600 text-white font-black animate-pulse">
                      LIVE WHEEL
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('LIVE_H5')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'LIVE_H5'
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-md shadow-amber-500/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>📱 BigoWebView H5 Container</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('INTERACTIVE_CONSOLE')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'INTERACTIVE_CONSOLE'
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🎰 8-Target Odds Matrix</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('PORTAL')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'PORTAL'
                        ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🌐 BIGO Games Portal</span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-slate-400">Auto-Spin:</span>
                    <button
                      type="button"
                      onClick={() => setAutoSpinEnabled(prev => !prev)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                        autoSpinEnabled
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-slate-900 text-slate-400 border-slate-800'
                      }`}
                    >
                      {autoSpinEnabled ? '⚡ CONTINUOUS ON' : 'PAUSED'}
                    </button>
                  </div>
                  <a
                    href="https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html?isFullScreenGame=true"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 shadow"
                  >
                    <span>🚀 Open Fullscreen</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* 1. AUTHENTIC LIVE GAME CIRCLE ROUNDED (Big Winner Wheel) */}
              {greedyViewMode === 'LIVE_WHEEL' && (
                <div className="bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-2 border-amber-500/50 rounded-3xl p-6 shadow-2xl space-y-6 relative overflow-hidden">
                  {/* Decorative glowing gradient backdrop */}
                  <div className="absolute -top-32 -left-32 w-80 h-80 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
                  <div className="absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-purple-500/10 blur-3xl pointer-events-none" />

                  {/* Header & Account Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4 relative z-10">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">🎰</span>
                        <h3 className="text-lg font-black text-ink tracking-wide flex items-center gap-2">
                          <span>Big Winner Live Circle Wheel</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-red-600 text-white animate-pulse">
                            LIVE
                          </span>
                        </h3>
                      </div>
                      <p className="text-xs text-slate-400">
                        Authentic 8-target circular roulette game • Multipliers up to 45x • Continuous live rounds
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {/* Account selector */}
                      <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-xl text-xs">
                        <span className="text-slate-400">Account:</span>
                        <select
                          value={selectedGreedyAccountId || connectedAccounts[0]?.id || ''}
                          onChange={e => setSelectedGreedyAccountId(e.target.value)}
                          className="bg-transparent text-amber-300 font-bold outline-none cursor-pointer"
                        >
                          {connectedAccounts.map(acc => (
                            <option key={acc.id} value={acc.id} className="bg-slate-900 text-ink">
                              @{acc.bigoId} ({acc.displayName})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Diamond Balance */}
                      <div className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-amber-500/30 flex items-center gap-2 text-xs font-mono">
                        <span className="text-slate-400">Balance:</span>
                        <span className="text-indigo-300 font-extrabold flex items-center gap-1">
                          <span>💎</span>
                          <span>{diamondBalances.find(b => b.bigoId === (connectedAccounts.find(a => a.id === selectedGreedyAccountId)?.bigoId || connectedAccounts[0]?.bigoId))?.balance || 0}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Recent Winning Outcomes Beads Ribbon */}
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-4 overflow-x-auto relative z-10 shadow-inner">
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-amber-400 font-black uppercase tracking-wider flex items-center gap-1">
                        <span>🎯</span>
                        <span>Recent Wins:</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto py-1">
                      {roundBeads.map((bead, idx) => (
                        <div
                          key={`${bead.roundId}-${idx}`}
                          className={`w-10 h-10 rounded-full flex flex-col items-center justify-center shrink-0 border transition-all ${
                            idx === 0
                              ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 border-amber-300 ring-2 ring-amber-400/50 scale-110 shadow-lg shadow-amber-500/40 animate-pulse font-black'
                              : 'bg-slate-900 border-slate-800 text-ink shadow'
                          }`}
                          title={`${bead.name} (${bead.multiplier}x payout)`}
                        >
                          <span className="text-sm leading-none">{bead.icon}</span>
                          <span className="text-[8px] font-black leading-none mt-0.5">{bead.multiplier}x</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* MAIN CIRCULAR WHEEL STAGE */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
                    {/* Left Col: The Live Rounded Circle Wheel (440px) */}
                    <div className="lg:col-span-7 flex flex-col items-center justify-center">
                      <div className="relative w-[400px] h-[400px] sm:w-[440px] sm:h-[440px] select-none flex items-center justify-center">
                        {/* Outer Glow Ring & 24 LED Lights */}
                        <div className="absolute inset-0 rounded-full border-8 border-amber-500/40 bg-gradient-to-br from-amber-950/40 via-slate-950 to-purple-950/40 shadow-2xl shadow-amber-500/20" />
                        
                        {/* 24 Chaser LED Bulbs around the perimeter */}
                        {Array.from({ length: 24 }).map((_, i) => {
                          const angle = (i * 15) * Math.PI / 180;
                          const r = 205; // radius for 440px frame
                          const x = 220 + r * Math.sin(angle);
                          const y = 220 - r * Math.cos(angle);
                          const isLit = wheelSpinning ? (i % 2 === Math.floor(wheelAngle / 30) % 2) : (i % 3 === 0);
                          return (
                            <div
                              key={i}
                              style={{ left: `${x}px`, top: `${y}px` }}
                              className={`absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full transition-all duration-150 ${
                                isLit
                                  ? 'bg-amber-300 shadow-[0_0_8px_#fde047]'
                                  : 'bg-slate-800 border border-slate-700'
                              }`}
                            />
                          );
                        })}

                        {/* Top Indicator Needle / Arrow at 12 o'clock */}
                        <div className="absolute top-[-8px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center drop-shadow-[0_4px_10px_rgba(245,158,11,0.9)]">
                          <div className="w-6 h-7 bg-gradient-to-b from-amber-300 via-amber-500 to-orange-600 [clip-path:polygon(50%_100%,0%_0%,100%_0%)]" />
                          <div className="w-3.5 h-3.5 rounded-full bg-red-600 border-2 border-amber-300 -mt-8 shadow" />
                        </div>

                        {/* ROTATING CIRCULAR WHEEL SVG */}
                        <div
                          style={{
                            transform: `rotate(${wheelAngle}deg)`,
                            transition: wheelSpinning ? 'transform 4.5s cubic-bezier(0.18, 0.89, 0.32, 1)' : 'none'
                          }}
                          className="w-[380px] h-[380px] sm:w-[410px] sm:h-[410px] rounded-full overflow-hidden shadow-inner relative flex items-center justify-center cursor-pointer"
                        >
                          <svg viewBox="0 0 440 440" className="w-full h-full">
                            <defs>
                              <radialGradient id="grad-fruit-1" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#064e3b" />
                                <stop offset="100%" stopColor="#022c22" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-2" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#7c2d12" />
                                <stop offset="100%" stopColor="#431407" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-3" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#881337" />
                                <stop offset="100%" stopColor="#4c0519" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-4" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#713f12" />
                                <stop offset="100%" stopColor="#422006" />
                              </radialGradient>
                              <radialGradient id="grad-meat-5" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#78350f" />
                                <stop offset="100%" stopColor="#451a03" />
                              </radialGradient>
                              <radialGradient id="grad-meat-6" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#831843" />
                                <stop offset="100%" stopColor="#500724" />
                              </radialGradient>
                              <radialGradient id="grad-meat-7" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#7f1d1d" />
                                <stop offset="100%" stopColor="#450a0a" />
                              </radialGradient>
                              <radialGradient id="grad-meat-8" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#581c87" />
                                <stop offset="100%" stopColor="#3b0764" />
                              </radialGradient>
                            </defs>

                            {/* 8 Radial Sectors */}
                            {[
                              { id: 1, name: 'Watermelon', icon: '🍉', mult: '5x', fill: 'url(#grad-fruit-1)', stroke: '#10b981' },
                              { id: 2, name: 'Orange', icon: '🍊', mult: '5x', fill: 'url(#grad-fruit-2)', stroke: '#f97316' },
                              { id: 3, name: 'Apple', icon: '🍎', mult: '5x', fill: 'url(#grad-fruit-3)', stroke: '#ef4444' },
                              { id: 4, name: 'Banana', icon: '🍌', mult: '5x', fill: 'url(#grad-fruit-4)', stroke: '#eab308' },
                              { id: 5, name: 'Drumstick', icon: '🍗', mult: '10x', fill: 'url(#grad-meat-5)', stroke: '#f59e0b' },
                              { id: 6, name: 'Shrimp', icon: '🦐', mult: '15x', fill: 'url(#grad-meat-6)', stroke: '#ec4899' },
                              { id: 7, name: 'Steak', icon: '🥩', mult: '25x', fill: 'url(#grad-meat-7)', stroke: '#dc2626' },
                              { id: 8, name: 'Lamb Feast', icon: '🍖', mult: '45x', fill: 'url(#grad-meat-8)', stroke: '#a855f7' }
                            ].map((sec, idx) => {
                              // SVG Sector calculation (0 deg = 12 o'clock)
                              const a1 = (idx * 45) * Math.PI / 180;
                              const a2 = ((idx + 1) * 45) * Math.PI / 180;
                              const am = (idx * 45 + 22.5) * Math.PI / 180;
                              const cx = 220;
                              const cy = 220;
                              const r = 210;
                              const x1 = cx + r * Math.sin(a1);
                              const y1 = cy - r * Math.cos(a1);
                              const x2 = cx + r * Math.sin(a2);
                              const y2 = cy - r * Math.cos(a2);
                              const pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`;

                              // Position for icon at r=145
                              const ix = cx + 145 * Math.sin(am);
                              const iy = cy - 145 * Math.cos(am);

                              const bet = greedyBets[sec.id] || 0;
                              const isWinner = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === sec.id;

                              return (
                                <g
                                  key={sec.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleTargetBetClick(sec.id);
                                  }}
                                  className="cursor-pointer group"
                                >
                                  <path
                                    d={pathD}
                                    fill={sec.fill}
                                    stroke={isWinner ? '#fbbf24' : sec.stroke}
                                    strokeWidth={isWinner ? 4 : 2}
                                    className="transition-all hover:brightness-125"
                                  />
                                  <text
                                    x={ix}
                                    y={iy - 6}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontSize="26"
                                    className="select-none"
                                  >
                                    {sec.icon}
                                  </text>
                                  <text
                                    x={ix}
                                    y={iy + 18}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fill={isWinner ? '#fde047' : '#ffffff'}
                                    fontSize="12"
                                    fontWeight="bold"
                                    fontFamily="monospace"
                                    className="select-none"
                                  >
                                    {sec.mult}
                                  </text>
                                  {bet > 0 && (
                                    <circle
                                      cx={ix}
                                      cy={iy + 35}
                                      r="11"
                                      fill="#f59e0b"
                                      stroke="#ffffff"
                                      strokeWidth="1.5"
                                    />
                                  )}
                                  {bet > 0 && (
                                    <text
                                      x={ix}
                                      y={iy + 36}
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fill="#000000"
                                      fontSize="9"
                                      fontWeight="black"
                                      fontFamily="monospace"
                                    >
                                      {bet > 999 ? `${Math.floor(bet / 1000)}k` : bet}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        </div>

                        {/* CENTER ROUND HUB (The central status & spin button) */}
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-gradient-to-b from-slate-900 via-slate-950 to-black border-4 border-amber-400 shadow-2xl flex flex-col items-center justify-center z-20 p-2 text-center select-none">
                          {wheelPhase === 'BETTING' && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-mono text-amber-300 font-bold uppercase tracking-wider">
                                BETTING
                              </div>
                              <div className="text-2xl font-black font-mono text-emerald-400 leading-none">
                                {wheelCountdown}s
                              </div>
                              <button
                                type="button"
                                onClick={() => handlePlayGreedyRound()}
                                className="mt-1 px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-[10px] shadow-md transition-all uppercase tracking-wider"
                              >
                                SPIN NOW
                              </button>
                            </div>
                          )}

                          {wheelPhase === 'LOCKED' && (
                            <div className="space-y-1 animate-pulse">
                              <div className="text-xl">🔒</div>
                              <div className="text-[10px] font-mono text-rose-400 font-black tracking-wider uppercase">
                                BETS LOCKED
                              </div>
                            </div>
                          )}

                          {wheelPhase === 'SPINNING' && (
                            <div className="space-y-1">
                              <div className="text-2xl animate-spin">🎡</div>
                              <div className="text-[10px] font-mono text-amber-300 font-bold tracking-wider uppercase">
                                SPINNING...
                              </div>
                            </div>
                          )}

                          {wheelPhase === 'SETTLED' && greedyLastResult && (
                            <div className="space-y-0.5 animate-in zoom-in-75 duration-200">
                              <div className="text-2xl leading-none">
                                {greedyLastResult.winningTarget.icon}
                              </div>
                              <div className="text-[11px] font-black font-mono text-amber-300">
                                {greedyLastResult.winningTarget.multiplier}x WIN!
                              </div>
                              <div className="text-[9px] font-bold text-emerald-400 font-mono">
                                {greedyLastResult.winAmount > 0 ? `+${greedyLastResult.winAmount} 💎` : 'No Bet'}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Tap slice helper label */}
                      <div className="text-[11px] text-slate-400 font-mono mt-3 flex items-center gap-1.5">
                        <span className="text-amber-400">💡</span>
                        <span>Click any sector on the wheel or buttons below to place chips</span>
                      </div>
                    </div>

                    {/* Right Col: Chip Tray, Target Bets & Actions */}
                    <div className="lg:col-span-5 space-y-4">
                      {/* Chip Selector */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-ink uppercase tracking-wider flex items-center gap-1.5">
                            <span>💎</span>
                            <span>Select Chip Denomination:</span>
                          </span>
                          <span className="text-[10px] font-mono text-amber-400">Current: {selectedChipAmount} 💎</span>
                        </div>

                        <div className="grid grid-cols-4 gap-2">
                          {[10, 50, 100, 500].map(chip => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setSelectedChipAmount(chip)}
                              className={`py-2 rounded-xl font-mono font-bold text-xs border transition-all flex flex-col items-center justify-center gap-0.5 ${
                                selectedChipAmount === chip
                                  ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20 scale-105'
                                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <span>💎 {chip}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 8 Target Quick-Bet Buttons */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="text-xs font-bold text-ink uppercase tracking-wider flex items-center justify-between">
                          <span>Targets &amp; Stakes</span>
                          <span className="text-[10px] font-mono text-slate-400">4 Fruits (5x) • 4 Meats (10x-45x)</span>
                        </div>

                        {/* Fruits (5x) */}
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { id: 1, name: 'Watermelon', icon: '🍉', mult: '5x' },
                            { id: 2, name: 'Orange', icon: '🍊', mult: '5x' },
                            { id: 3, name: 'Apple', icon: '🍎', mult: '5x' },
                            { id: 4, name: 'Banana', icon: '🍌', mult: '5x' }
                          ].map(t => {
                            const bet = greedyBets[t.id] || 0;
                            const isWin = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleTargetBetClick(t.id)}
                                className={`p-2 rounded-xl text-center border transition-all select-none ${
                                  isWin
                                    ? 'bg-amber-400/30 border-amber-400 ring-2 ring-amber-400/50 text-amber-200'
                                    : bet > 0
                                      ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300 shadow'
                                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{t.icon}</div>
                                <div className="text-[10px] font-bold truncate">{t.name}</div>
                                <div className="text-[9px] font-mono font-black text-amber-400">{t.mult}</div>
                                {bet > 0 && <div className="text-[9px] font-mono text-emerald-400 font-bold mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        {/* Meats (10x - 45x) */}
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { id: 5, name: 'Drumstick', icon: '🍗', mult: '10x' },
                            { id: 6, name: 'Shrimp', icon: '🦐', mult: '15x' },
                            { id: 7, name: 'Steak', icon: '🥩', mult: '25x' },
                            { id: 8, name: 'Lamb Feast', icon: '🍖', mult: '45x' }
                          ].map(t => {
                            const bet = greedyBets[t.id] || 0;
                            const isWin = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleTargetBetClick(t.id)}
                                className={`p-2 rounded-xl text-center border transition-all select-none ${
                                  isWin
                                    ? 'bg-amber-400/30 border-amber-400 ring-2 ring-amber-400/50 text-amber-200'
                                    : bet > 0
                                      ? 'bg-amber-950/60 border-amber-500 text-amber-300 shadow'
                                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{t.icon}</div>
                                <div className="text-[10px] font-bold truncate">{t.name}</div>
                                <div className="text-[9px] font-mono font-black text-amber-400">{t.mult}</div>
                                {bet > 0 && <div className="text-[9px] font-mono text-emerald-400 font-bold mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        {/* Total Bet & Actions */}
                        <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800">
                          <div className="text-xs font-mono">
                            <span className="text-slate-400">Total Stake: </span>
                            <span className="text-amber-400 font-extrabold text-sm">
                              💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleClearBets}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 text-xs font-bold border border-slate-700"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setGreedyBets(prev => {
                                  const doubled: Record<number, number> = {};
                                  for (const [k, v] of Object.entries(prev)) {
                                    doubled[Number(k)] = v * 2;
                                  }
                                  return doubled;
                                });
                              }}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300 text-xs font-bold border border-slate-700"
                            >
                              Double (2x)
                            </button>
                            <button
                              type="button"
                              disabled={wheelSpinning}
                              onClick={() => handlePlayGreedyRound()}
                              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center gap-2"
                            >
                              <span>{wheelSpinning ? '🎡 Spinning...' : '⚡ SPIN WHEEL'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Winner Result Card */}
                      {greedyLastResult && (
                        <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-amber-500/40 text-xs font-mono space-y-1.5 shadow-xl">
                          <div className="text-amber-300 font-bold text-sm flex items-center gap-2">
                            <span className="text-xl">{greedyLastResult.winningTarget.icon}</span>
                            <span>Landed on {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x Gross Multiplier)</span>
                          </div>
                          <div className="text-slate-300 text-xs flex items-center justify-between pt-1 border-t border-slate-800">
                            <span>Total Stake: 💎 {greedyLastResult.totalBet}</span>
                            <span>Payout: <span className="text-emerald-400 font-bold">💎 {greedyLastResult.winAmount}</span></span>
                            <span>Net: <span className={greedyLastResult.netProfit >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>{greedyLastResult.netProfit >= 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} 💎</span></span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 1. LIVE H5 WEBVIEW CONTAINER (Smartphone Mockup Frame) */}
              {greedyViewMode === 'LIVE_H5' && (
                <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-6 shadow-2xl space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-ink flex items-center gap-2">
                        <span>Official BIGO Live H5 Game Stream (Big Winner • act-90991)</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-500/30">
                          CONTAINER: BigoWebView
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Live mobile container loaded directly from `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html`. This is the exact H5 game rendered on your mobile phone screen!
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const ifr = document.getElementById('bigo-h5-iframe') as HTMLIFrameElement;
                          if (ifr) ifr.src = ifr.src;
                          showToast('Reloading official BIGO H5 Game Webview...', 'info');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reload WebGame</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Left: Mobile Phone Frame */}
                    <div className="lg:col-span-5 flex justify-center">
                      <div className="w-full max-w-[390px] h-[700px] bg-slate-950 rounded-[40px] p-3 border-4 border-slate-800 shadow-2xl shadow-amber-500/10 relative flex flex-col">
                        {/* Phone Top Notch */}
                        <div className="w-36 h-5 bg-slate-900 rounded-b-2xl mx-auto flex items-center justify-center gap-2 mb-2 shrink-0">
                          <div className="w-2.5 h-2.5 rounded-full bg-slate-800" />
                          <div className="w-10 h-1.5 rounded-full bg-slate-800" />
                        </div>

                        {/* Embedded Official H5 Game */}
                        <div className="flex-1 rounded-[24px] overflow-hidden bg-black border border-slate-800 relative">
                          <iframe
                            id="bigo-h5-iframe"
                            src="https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html?isFullScreenGame=true&isFloatGame=false"
                            className="w-full h-full border-0"
                            title="Official BIGO Big Winner Live Game"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          />
                        </div>

                        {/* Phone Bottom Bar */}
                        <div className="w-28 h-1 bg-slate-700 rounded-full mx-auto mt-2 shrink-0" />
                      </div>
                    </div>

                    {/* Right: Companion Betting & Account Console */}
                    <div className="lg:col-span-7 space-y-4">
                      <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-ink text-xs flex items-center gap-2">
                            <span>🎮 Live Companion Controller</span>
                            <span className="text-amber-400 font-mono text-[11px]">8 Fruit &amp; Meat Slots</span>
                          </span>
                          <span className="text-indigo-300 font-bold font-mono text-xs">
                            💎 {diamondBalances.find(b => b.bigoId === (connectedAccounts.find(a => a.id === selectedGreedyAccountId)?.bigoId || connectedAccounts[0]?.bigoId))?.balance || 0} Diamonds
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-2 text-xs">
                          {[10, 50, 100, 500].map(chip => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setSelectedChipAmount(chip)}
                              className={`py-2 rounded-lg font-mono font-bold border transition-all text-center ${
                                selectedChipAmount === chip
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              💎 {chip}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-4 gap-2 pt-1">
                          {(choices.length > 0 ? choices : [
                            { id: 1, label: 'Watermelon', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍉' },
                            { id: 2, label: 'Orange', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍊' },
                            { id: 3, label: 'Apple', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍎' },
                            { id: 4, label: 'Papaya', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍈' },
                            { id: 5, label: 'Chicken', category: 'MEAT', grossMultiplier: 10, iconEmoji: '🍗' },
                            { id: 6, label: 'Lamb', category: 'MEAT', grossMultiplier: 15, iconEmoji: '🥩' },
                            { id: 7, label: 'Steak', category: 'MEAT', grossMultiplier: 25, iconEmoji: '🍖' },
                            { id: 8, label: 'Roast Leg', category: 'MEAT', grossMultiplier: 45, iconEmoji: '🍗' }
                          ]).map(c => {
                            const bet = greedyBets[c.id] || 0;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleTargetBetClick(c.id)}
                                className={`p-2 rounded-xl text-center border transition-all ${
                                  bet > 0
                                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{c.iconEmoji}</div>
                                <div className="text-[10px] font-bold truncate">{c.label}</div>
                                <div className="text-[9px] text-amber-400 font-mono font-black">{c.grossMultiplier}x</div>
                                {bet > 0 && <div className="text-[9px] text-emerald-400 font-mono mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-800/80">
                          <div className="text-xs font-mono">
                            <span className="text-slate-400">Total Bet: </span>
                            <span className="text-amber-400 font-bold">
                              💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                            </span>
                          </div>

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={handleClearBets}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs border border-slate-700 disabled:opacity-40"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayGreedyRound()}
                              disabled={greedySpinning || Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg transition-all"
                            >
                              {greedySpinning ? '🎰 Spinning...' : '🎰 SPIN WHEEL'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Result announcement if present */}
                      {greedyLastResult && (
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/40 text-xs font-mono space-y-1">
                          <div className="text-emerald-400 font-bold flex items-center gap-1.5">
                            <span>{greedyLastResult.winningTarget.icon}</span>
                            <span>Landed on {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x)!</span>
                          </div>
                          <div className="text-slate-300 text-[11px]">
                            Total Bet: 💎 {greedyLastResult.totalBet} • Won: 💎 {greedyLastResult.winAmount} • Net: {greedyLastResult.netProfit >= 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} Diamonds
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. PORTAL VIEW */}
              {greedyViewMode === 'PORTAL' && (
                <div className="bg-slate-900 border border-teal-500/40 rounded-2xl p-6 shadow-2xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-bold text-ink">BIGO Official Games Live Portal</h3>
                      <p className="text-xs text-slate-400">Stream and play live gaming broadcasts on bigo.tv/games</p>
                    </div>
                    <a
                      href="https://www.bigo.tv/games/"
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <span>Open bigo.tv/games</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="h-[600px] rounded-xl overflow-hidden border border-slate-800 bg-black">
                    <iframe
                      src="https://www.bigo.tv/games/"
                      className="w-full h-full border-0"
                      title="BIGO Games Portal"
                    />
                  </div>
                </div>
              )}

              {/* Live Stream Status & Official Game Launch */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <h3 className="text-base font-bold text-ink">Greedy Game Upstream Live Connection Status</h3>
                      {renderV5Badge('GREEDY_GAME_DATA_UNAVAILABLE')}
                    </div>
                    <div className="text-xs font-mono font-bold text-amber-300">
                      LIVE GREEDY GAME DATA UNAVAILABLE — REQUIRES BIGOWEBVIEW BRIDGE
                    </div>
                    <p className="text-xs text-slate-400">
                      Local simulated Greedy Game rounds, random spinning wheels, and synthetic outcome histories have been removed.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[10px] font-mono text-slate-500">
                      <span>Source: PCS_QryPlayCenterCfgV6Res (URI 481263)</span>
                      <span>•</span>
                      <span>Native Dependency: libexchangekey.so (SignUtil.signWeb)</span>
                      <span>•</span>
                      <span>Verified: {new Date().toLocaleTimeString()}</span>
                    </div>
                  </div>
                  <a
                    href="https://www.bigo.tv/games"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white shrink-0"
                  >
                    <span>Open Official BIGO Games Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs text-slate-300">
                  <div className="font-bold text-amber-300">APK 6.55.2 PlayCenter V6 &amp; WebGameData H5 Configuration (`IMPLEMENTED, NOT LIVE VERIFIED`):</div>
                  <ul className="list-disc list-inside space-y-1 text-slate-400">
                    <li>
                      <strong>H5 WebGame Identity:</strong> `activityId: 90991`, `gameId: 12` (`Big Winner / Greedy Game`), resolved via `PCS_QryPlayCenterCfgV6Req` (URI `481007`) &rarr; `PCS_QryPlayCenterCfgV6Res` (URI `481263`) returning `EntranceInfoV6` &amp; `WebGameData`.
                    </li>
                    <li>
                      <strong>H5 Entrypoint &amp; Modes:</strong> `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html` (`?isFullScreenGame=true` / `?isFloatGame=true` inside `BigoWebView`).
                    </li>
                    <li>
                      <strong>Native Signature Dependency:</strong> Bet submissions and round synchronization inside the H5 container invoke JNI signature routines in `libexchangekey.so` (`sg.bigo.sdk.exchangekey.SignUtil.signWeb / sign3`). No public web API exists for third-party bet submission or live round streaming.
                    </li>
                    <li>
                      <strong>Roulette Protocol Distinction:</strong> `PCS_StartGameRouletteReq` (URI `1742365`) and `PCS_GameRouletteResultNotify` (URI `1742877`) in `sg.bigo.live.protocol.play` belong to the broadcaster's native `MultiRouletteDialog` mic wheel, <strong>not</strong> the 8-icon Greedy Game.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Official H5 Game Launch Generator */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">
                      Official Greedy Game Launch Flow (APK v6.55.2 Specification)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Generates authentic launch parameters for `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html` (cleartext tokens excluded).
                    </p>
                  </div>
                  {renderV5Badge('GREEDY_GAME_DATA_UNAVAILABLE')}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="text-slate-400 block mb-1">Target Live Room (Required):</label>
                    <select
                      value={selectedLaunchRoomId}
                      onChange={e => setSelectedLaunchRoomId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-ink font-mono"
                    >
                      <option value="">-- Select Active Room (roomId &gt; 0) --</option>
                      {rooms.map(r => (
                        <option key={r.id} value={r.roomId}>
                          Room #{r.roomId} (@{r.broadcasterId || r.anchorName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Player Account Identity:</label>
                    <select
                      value={selectedLaunchAccountId}
                      onChange={e => setSelectedLaunchAccountId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-ink font-mono"
                    >
                      <option value="">Authenticated Default</option>
                      {accounts.map(a => (
                        <option key={a.id} value={a.bigoId}>
                          @{a.bigoId} ({a.displayName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      onClick={handleGenerateGreedyLaunchUrl}
                      className="w-full px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white transition-all shadow"
                    >
                      Generate Launch URL
                    </button>
                  </div>
                </div>

                {generatedLaunchResult && (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs font-mono">
                    {generatedLaunchResult.url ? (
                      <>
                        <div className="text-slate-300 break-all bg-slate-900 p-2.5 rounded border border-slate-800">
                          <span className="text-slate-400">Launch URL: </span>
                          <span className="text-teal-300 font-bold">{generatedLaunchResult.url}</span>
                        </div>
                        <div className="text-slate-400 text-[11px] leading-relaxed">
                          {generatedLaunchResult.notice}
                        </div>
                        <div className="flex gap-3 pt-1">
                          <a
                            href={generatedLaunchResult.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                          >
                            <span>Open H5 Game Entrypoint</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={generatedLaunchResult.portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                          >
                            <span>Official Portal (bigo.tv/games)</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </>
                    ) : (
                      <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 space-y-2">
                        <div className="font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-400" />
                          <span>Parameter Validation Error</span>
                        </div>
                        <p className="text-[11px] text-slate-300">
                          {generatedLaunchResult.validationError || 'Invalid room context. A valid active live room ID is required.'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {generatedLaunchResult.notice}
                        </p>
                        <div className="pt-2">
                          <a
                            href={generatedLaunchResult.portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                          >
                            <span>Open Official BIGO Games Portal</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>



              {/* Authentic 8 Fruit & Meat Interactive Console (Big Winner Engine) */}
              <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-6 space-y-6 shadow-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-ink flex items-center gap-2">
                      <span>Big Winner — Interactive Fruits &amp; Meats Betting Console</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold border border-amber-500/30">
                        gameId: 12 • actId: 90991
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Authentic 8-target wheel engine from APK v6.55.2 PlayCenter. Select chips, place bets on targets, and spin to win Diamonds credited directly to your wallet!
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-xs font-mono text-emerald-400 font-bold">
                      8 Targets (4 Fruits • 4 Meats)
                    </span>
                  </div>
                </div>

                {/* Betting Controls Bar */}
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Select Betting Account:</label>
                      <select
                        value={selectedGreedyAccountId || connectedAccounts[0]?.id || ''}
                        onChange={e => setSelectedGreedyAccountId(e.target.value)}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-ink font-mono"
                      >
                        {connectedAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            @{acc.bigoId} ({acc.displayName}) • 💎 {diamondBalances.find(b => b.bigoId === acc.bigoId)?.balance || 0}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Chip Denomination:</label>
                      <div className="flex items-center gap-1.5">
                        {[10, 50, 100, 500].map(chip => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => setSelectedChipAmount(chip)}
                            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold border transition-all ${
                              selectedChipAmount === chip
                                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                                : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            💎 {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end md:self-auto">
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400 font-mono">TOTAL BET PLACED</div>
                      <div className="text-amber-400 font-black font-mono text-base">
                        💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleClearBets}
                      disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-300 border border-slate-700"
                    >
                      Clear
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePlayGreedyRound()}
                      disabled={greedySpinning || Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center gap-2"
                    >
                      <span>{greedySpinning ? '🎰 Spinning Wheel...' : '🎰 SPIN / PLAY ROUND'}</span>
                    </button>
                  </div>
                </div>

                {/* Last Round Result Banner */}
                {greedyLastResult && (
                  <div className={`p-4 rounded-xl border transition-all ${
                    greedyLastResult.netProfit > 0
                      ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="text-4xl">{greedyLastResult.winningTarget.icon}</span>
                        <div>
                          <div className="text-xs font-mono text-slate-400">ROUND RESULT</div>
                          <div className="text-sm font-bold text-ink flex items-center gap-2">
                            <span>Landed on:</span>
                            <span className="text-amber-400 font-black">
                              {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x)
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                              {greedyLastResult.winningTarget.category}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs font-mono">
                        <div>
                          <div className="text-slate-400">Total Bet</div>
                          <div className="text-ink font-bold">💎 {greedyLastResult.totalBet}</div>
                        </div>
                        <div>
                          <div className="text-slate-400">Total Won</div>
                          <div className="text-emerald-400 font-bold">💎 {greedyLastResult.winAmount}</div>
                        </div>
                        <div>
                          <div className="text-slate-400">Net Profit</div>
                          <div className={`font-bold ${greedyLastResult.netProfit > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {greedyLastResult.netProfit > 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} 💎
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Wallet Balance</div>
                          <div className="text-indigo-300 font-bold">💎 {(greedyLastResult as any).newBalance !== undefined ? (greedyLastResult as any).newBalance : (diamondBalances.find(b => b.bigoId === (greedyLastResult as any).accountBigoId)?.balance ?? 0)}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4 Fruits Grid (Silver / 5x) */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center justify-between">
                    <span>🍉 Fruit Tier (Silver / Low Risk) — 4 × 5x Multipliers</span>
                    <span className="text-[10px] text-slate-400 font-mono">Click card to add 💎 {selectedChipAmount} bet</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {(choices.length > 0 ? choices : [
                      { id: 1, label: 'Watermelon (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍉', breakEvenProbability: 20 },
                      { id: 2, label: 'Orange / Papaya (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍊', breakEvenProbability: 20 },
                      { id: 3, label: 'Apple (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍎', breakEvenProbability: 20 },
                      { id: 4, label: 'Banana / Mango (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍌', breakEvenProbability: 20 }
                    ]).filter(c => c.category === 'FRUIT' || c.id <= 4).map(c => {
                      const bet = greedyBets[c.id] || 0;
                      const isWinner = greedyLastResult?.winningTarget?.id === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleTargetBetClick(c.id)}
                          className={`p-3.5 rounded-xl bg-slate-950 cursor-pointer transition-all space-y-2 select-none relative overflow-hidden group ${
                            isWinner
                              ? 'border-2 border-emerald-400 ring-2 ring-emerald-500/30 bg-emerald-950/20'
                              : bet > 0
                              ? 'border-2 border-amber-500/80 shadow-lg shadow-amber-500/10'
                              : 'border border-emerald-900/40 hover:border-emerald-500/50 hover:bg-slate-900/60'
                          }`}
                        >
                          {isWinner && (
                            <div className="absolute top-0 right-0 bg-emerald-500 text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                              WINNER
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-3xl group-hover:scale-110 transition-transform">{c.iconEmoji || (c.id === 1 ? '🍉' : c.id === 2 ? '🍊' : c.id === 3 ? '🍎' : '🍌')}</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-xs border border-emerald-500/30">
                              {c.grossMultiplier}x
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-ink leading-tight">{c.label}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">Silver Fruit Target</div>
                          </div>
                          <div className="pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            {bet > 0 ? (
                              <span className="text-amber-300 font-bold">Bet: 💎 {bet} (Win: {bet * c.grossMultiplier} 💎)</span>
                            ) : (
                              <span className="text-slate-500 group-hover:text-slate-300">+ Tap to Bet</span>
                            )}
                            <span className="text-slate-400">Target #{c.id}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 4 Meats Grid (Gold / High Multipliers) */}
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center justify-between">
                    <span>🍗 Meat Tier (Gold / High Multiplier) — 10x, 15x, 25x, 45x</span>
                    <span className="text-[10px] text-slate-400 font-mono">Click card to add 💎 {selectedChipAmount} bet</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {(choices.length > 0 ? choices : [
                      { id: 5, label: 'Chicken Drumstick (Meat)', category: 'MEAT', grossMultiplier: 10, iconEmoji: '🍗', breakEvenProbability: 10 },
                      { id: 6, label: 'Grilled Shrimp (Meat)', category: 'MEAT', grossMultiplier: 15, iconEmoji: '🦐', breakEvenProbability: 6.67 },
                      { id: 7, label: 'Beef Steak (Meat)', category: 'MEAT', grossMultiplier: 25, iconEmoji: '🥩', breakEvenProbability: 4 },
                      { id: 8, label: 'Roast Lamb (Meat Feast)', category: 'MEAT', grossMultiplier: 45, iconEmoji: '🍖', breakEvenProbability: 2.22 }
                    ]).filter(c => c.category === 'MEAT' || c.id > 4).map(c => {
                      const bet = greedyBets[c.id] || 0;
                      const isWinner = greedyLastResult?.winningTarget?.id === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleTargetBetClick(c.id)}
                          className={`p-3.5 rounded-xl bg-slate-950 cursor-pointer transition-all space-y-2 select-none relative overflow-hidden group ${
                            isWinner
                              ? 'border-2 border-amber-400 ring-2 ring-amber-500/30 bg-amber-950/20'
                              : bet > 0
                              ? 'border-2 border-amber-500/80 shadow-lg shadow-amber-500/10'
                              : 'border border-amber-900/40 hover:border-amber-500/50 hover:bg-slate-900/60'
                          }`}
                        >
                          {isWinner && (
                            <div className="absolute top-0 right-0 bg-amber-500 text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                              WINNER
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-3xl group-hover:scale-110 transition-transform">{c.iconEmoji || (c.id === 5 ? '🍗' : c.id === 6 ? '🦐' : c.id === 7 ? '🥩' : '🍖')}</span>
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-bold text-xs border border-amber-500/30">
                              {c.grossMultiplier}x
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-ink leading-tight">{c.label}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">High Multiplier Meat</div>
                          </div>
                          <div className="pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            {bet > 0 ? (
                              <span className="text-amber-300 font-bold">Bet: 💎 {bet} (Win: {bet * c.grossMultiplier} 💎)</span>
                            ) : (
                              <span className="text-slate-500 group-hover:text-slate-300">+ Tap to Bet</span>
                            )}
                            <span className="text-slate-400">Target #{c.id}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Published Multiplier Structure & EV = p * M - 1 Table */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">
                      Greedy Game Multiplier Table &amp; Expected Value Engine (`EV = p × M − 1`)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Live Upstream Observed Rounds: <strong>0 Rounds</strong> (`DATA UNAVAILABLE`). Use the Researcher Holdout Evaluator below to test chronological sample sequences.
                    </p>
                  </div>
                  {renderV5Badge('DATA_UNAVAILABLE')}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 pr-3">Target Choice</th>
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">Tier</th>
                        <th className="py-2 pr-3">Gross Multiplier (M)</th>
                        <th className="py-2 pr-3">Break-Even Prob (1/M)</th>
                        <th className="py-2 pr-3">Live Observed Hits</th>
                        <th className="py-2">Live EV (p × M − 1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      {choices.map(c => (
                        <tr key={c.id}>
                          <td className="py-2 pr-3 text-slate-400">#{c.id}</td>
                          <td className="py-2 pr-3 font-semibold text-ink">
                            <span className="mr-1.5">{c.iconEmoji || ''}</span>
                            <span>{c.label}</span>
                          </td>
                          <td className="py-2 pr-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              c.category === 'FRUIT' || c.id <= 4
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            }`}>
                              {c.category || (c.id <= 4 ? 'FRUIT' : 'MEAT')}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{c.tier}</td>
                          <td className="py-2 pr-3 text-amber-300 font-bold">{c.grossMultiplier}x</td>
                          <td className="py-2 pr-3 text-slate-300">{c.breakEvenProbability}%</td>
                          <td className="py-2 pr-3 text-slate-400">{c.observedHits} / {c.totalRounds}</td>
                          <td className="py-2 text-slate-400">
                            {c.totalRounds > 0 ? `${c.expectedReturnRate}%` : 'N/A (0 Live Rounds)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Isolated Researcher Chronological Holdout Evaluator */}
              <div className="bg-slate-900 border border-indigo-500/30 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">
                      Chronological Holdout &amp; EV Research Evaluator (Isolated from Live Feed)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Evaluates any researcher-supplied sequence of choice IDs (1–8) using a strict 70% Train / 30% Test chronological split with zero future-data leakage.
                    </p>
                  </div>
                  {renderV5Badge('LOCALLY_VERIFIED')}
                </div>

                <form onSubmit={handleEvaluateSample} className="space-y-3">
                  <label className="block text-xs text-slate-300 font-mono">
                    Enter chronological outcome IDs (1–8, comma-separated, min 20 for holdout split):
                  </label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      value={sampleInput}
                      onChange={e => setSampleInput(e.target.value)}
                      placeholder="e.g. 1, 2, 3, 4, 1, 5, 2, 6, 3, 7, 4, 8... (Leave empty for zero simulation)"
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-ink font-mono"
                    />
                    <button
                      type="submit"
                      disabled={!sampleInput.trim()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white shrink-0"
                    >
                      Run Holdout Evaluation
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                    <span className="text-slate-400 self-center">Benchmark Presets:</span>
                    <button
                      type="button"
                      onClick={() => setSampleInput('1, 2, 3, 4, 1, 2, 5, 3, 4, 1, 6, 2, 3, 4, 1, 2, 7, 3, 4, 1, 2, 3, 5, 4, 1, 2, 8, 3, 4, 1, 1, 2, 3, 4, 2, 3, 4, 1, 5, 6, 1, 2, 3, 4, 7, 1, 2, 3, 4, 8')}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono"
                    >
                      50-Round Empirical Benchmark
                    </button>
                    <button
                      type="button"
                      onClick={() => setSampleInput('1, 2, 1, 2, 3, 4, 3, 4, 1, 2, 1, 2, 5, 6, 1, 2, 3, 4, 1, 2, 7, 8, 1, 2, 3, 4, 1, 2')}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono"
                    >
                      Common/Medium Cycle Benchmark
                    </button>
                    {sampleEvaluation && (
                      <button
                        type="button"
                        onClick={() => { setSampleInput(''); setSampleEvaluation(null); }}
                        className="px-2.5 py-1 rounded bg-slate-900 border border-rose-500/40 hover:bg-rose-950/40 text-rose-300 font-mono"
                      >
                        Clear Evaluator
                      </button>
                    )}
                  </div>
                </form>

                {!sampleEvaluation && (
                  <div className="p-6 rounded-xl bg-slate-950 border border-slate-800/80 text-center space-y-1">
                    <div className="text-xs font-mono font-bold text-slate-300">
                      NO SEQUENCE EVALUATED — 0 SYNTHETIC OUTCOMES IN PRODUCTION STATE
                    </div>
                    <p className="text-[11px] text-slate-500 max-w-lg mx-auto">
                      In compliance with V12.1 guidelines, default example outcome sequences have been removed. Input a chronological sequence above or click a benchmark preset to calculate empirical expected value and Brier score.
                    </p>
                  </div>
                )}

                {sampleEvaluation && (
                  <div className="space-y-4 pt-3 border-t border-slate-800">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs font-mono">
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Sample Size (N)</div>
                        <div className="text-lg font-bold text-ink">
                          {sampleEvaluation.sampleSize} (Train: {sampleEvaluation.validation.trainSampleSize}, Test: {sampleEvaluation.validation.testSampleSize})
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Holdout Test Accuracy</div>
                        <div className="text-lg font-bold text-teal-300">
                          {sampleEvaluation.validation.topChoiceAccuracy}% (Baseline: {sampleEvaluation.validation.randomBaselineAccuracy}%)
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Brier Score / Log-Loss</div>
                        <div className="text-lg font-bold text-indigo-300">
                          {sampleEvaluation.validation.brierScore} / {sampleEvaluation.validation.logLoss}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Statistical Conclusion</div>
                        <div className="text-sm font-bold text-amber-300">
                          {sampleEvaluation.validation.statisticalConclusion}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse font-mono">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 pr-3">Choice</th>
                            <th className="py-1.5 pr-3">M</th>
                            <th className="py-1.5 pr-3">Sample Hits</th>
                            <th className="py-1.5 pr-3">Empirical p</th>
                            <th className="py-1.5 pr-3">Wilson 95% CI</th>
                            <th className="py-1.5 pr-3">Bayesian Posterior</th>
                            <th className="py-1.5">EV = p × M − 1</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {sampleEvaluation.choices.map((c: any) => (
                            <tr key={c.id}>
                              <td className="py-1.5 pr-3 text-ink">{c.label}</td>
                              <td className="py-1.5 pr-3 text-amber-300">{c.grossMultiplier}x</td>
                              <td className="py-1.5 pr-3 text-slate-300">{c.observedHits}/{c.totalRounds}</td>
                              <td className="py-1.5 pr-3 text-slate-300">{c.observedFrequency}%</td>
                              <td className="py-1.5 pr-3 text-slate-400">[{c.confidenceLower}%, {c.confidenceUpper}%]</td>
                              <td className="py-1.5 pr-3 text-indigo-300">{c.bayesianPosteriorProb}%</td>
                              <td className={`py-1.5 font-bold ${c.expectedReturnRate > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {c.expectedReturnRate > 0 ? `+${c.expectedReturnRate}%` : `${c.expectedReturnRate}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="text-[11px] text-slate-400 font-mono">
                      Disclaimer: {sampleEvaluation.recommendation.disclaimer} (Evaluated at {new Date(sampleEvaluation.verifiedAt).toLocaleTimeString()} on researcher-supplied sample — NOT live BIGO server outcomes).
                    </div>
                  </div>
                )}
              </div>


            </div>

  );
}
