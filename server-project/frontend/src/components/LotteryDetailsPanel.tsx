import React from 'react';
import { Gift, HelpCircle, Users, CheckCircle2, ExternalLink, RefreshCw } from 'lucide-react';
import { BigoAccount, TreasureBox, LotteryToolsInfo } from '../types';

export interface LotteryDetailsPanelProps {
  treasureBoxes: TreasureBox[];
  treasureBoxesHistory: TreasureBox[];
  selectedLotteryId: string | null;
  setSelectedLotteryId: (id: string | null) => void;
  accounts: BigoAccount[];
  connectedAccounts: BigoAccount[];
  selectedDetailsAccountId: string;
  setSelectedDetailsAccountId: (id: string) => void;
  currentTimeMs: number;
  activeLotteryInfo: LotteryToolsInfo | null;
  taskFinished: boolean;
  passKeywordInput: string;
  setPassKeywordInput: (value: string) => void;
  selectedLotteryAccountIds: string[];
  setSelectedLotteryAccountIds: React.Dispatch<React.SetStateAction<string[]>>;
  lotteryParticipating: boolean;
  detailsEligibility: any;
  detailsEligibilityLoading: boolean;
  setShowRulesHelpModal: (show: boolean) => void;
  setActiveTab: (tab: string) => void;
  handleCheckDetailsEligibility: (boxId: string, accountId?: string) => void;
  handleParticipateMulti: (actId: string, wordOrKey?: string, accountIds?: string[]) => void;
  handleRecordLotteryNavigation: (boxId: string) => void;
  renderV5Badge: (status?: string | null) => React.ReactNode;
}

export default function LotteryDetailsPanel(props: LotteryDetailsPanelProps) {
  const {
    treasureBoxes,
    treasureBoxesHistory,
    selectedLotteryId,
    setSelectedLotteryId,
    accounts,
    connectedAccounts,
    selectedDetailsAccountId,
    setSelectedDetailsAccountId,
    currentTimeMs,
    activeLotteryInfo,
    taskFinished,
    passKeywordInput,
    setPassKeywordInput,
    selectedLotteryAccountIds,
    setSelectedLotteryAccountIds,
    lotteryParticipating,
    detailsEligibility,
    detailsEligibilityLoading,
    setShowRulesHelpModal,
    setActiveTab,
    handleCheckDetailsEligibility,
    handleParticipateMulti,
    handleRecordLotteryNavigation,
    renderV5Badge
  } = props;

            const currentBox = treasureBoxes.find(b => b.id === selectedLotteryId) || treasureBoxes[0] || treasureBoxesHistory[0];
            const currentAccount = accounts.find(a => a.id === selectedDetailsAccountId) || connectedAccounts[0] || accounts[0];

            return (
              <div className="space-y-6">
                {/* Header Notice */}
                <div className="ds-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-teal-300 font-bold text-sm">
                      <Gift className="w-4 h-4 text-purple-400" />
                      <span>Fan Lottery Detailed Event Analysis &amp; Account Selection</span>
                    </div>
                    {renderV5Badge(currentBox ? currentBox.externalStatus : 'DATA_UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Select any discovered live room lottery and evaluate the eligibility of your linked BIGO accounts against official APK v6.55.2 condition rules (`condType: 0..4`).
                  </p>
                </div>

                {/* Event Selector & Controls */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="w-full md:w-2/3 flex items-center gap-3">
                    <label className="text-xs text-slate-400 shrink-0">Selected Lottery Event:</label>
                    <select
                      value={currentBox?.id || ''}
                      onChange={e => {
                        setSelectedLotteryId(e.target.value);
                        handleCheckDetailsEligibility(e.target.value, currentAccount?.id);
                      }}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-ink font-mono"
                    >
                      {treasureBoxes.map(b => (
                        <option key={b.id} value={b.id}>
                          [ACTIVE] #{b.roomId} (@{b.broadcasterId || b.sponsorName}) • {b.prizeNum} {b.prizeCurrency} • ActID: {b.actId}
                        </option>
                      ))}
                      {treasureBoxesHistory.map(b => (
                        <option key={b.id} value={b.id}>
                          [HISTORICAL] #{b.roomId} (@{b.broadcasterId || b.sponsorName}) • {b.prizeNum} {b.prizeCurrency} • ActID: {b.actId}
                        </option>
                      ))}
                      {treasureBoxes.length === 0 && treasureBoxesHistory.length === 0 && (
                        <option value="">0 Active or Historical Lotteries Discovered</option>
                      )}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <button
                      onClick={() => setActiveTab('lottery')}
                      className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                    >
                      ← Back to Lottery Finder
                    </button>
                  </div>
                </div>

                {!currentBox ? (
                  <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2">
                    <div className="text-sm font-bold text-slate-300 font-mono">
                      NO LOTTERY EVENT SELECTED
                    </div>
                    <p className="text-xs text-slate-400 max-w-xl mx-auto">
                      Use the <strong>Fan Lottery Finder</strong> tab to discover live broadcast rooms and capture active lottery announcements (`PSC_RoomLotteryStartNotify` URI 335855).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* EXACT BIGO ANDROID SCREENSHOT C: Participation Modal (LotteryToolsJoinLotteryDialog) */}
                    <div className="max-w-md mx-auto bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950 border border-slate-700/80 rounded-3xl p-6 shadow-2xl space-y-6 relative overflow-hidden">
                      {/* Dialog Top Bar */}
                      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                        <button
                          onClick={() => setShowRulesHelpModal(true)}
                          className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-all"
                          title="Rules & Instructions"
                        >
                          <HelpCircle className="w-4 h-4" />
                        </button>
                        <h3 className="text-sm font-bold text-ink text-center tracking-wide">
                          Complete missions and divide rewards
                        </h3>
                        <button
                          onClick={() => setActiveTab('lottery')}
                          className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-all"
                          title="Close Dialog"
                        >
                          ✕
                        </button>
                      </div>

                      {/* Reward Banner */}
                      <div className="text-center py-4 bg-gradient-to-b from-purple-950/40 to-transparent rounded-2xl border border-purple-500/20 relative">
                        <div className="text-5xl mb-2 filter drop-shadow">💎</div>
                        <div className="text-2xl font-black text-ink tracking-tight">
                          {activeLotteryInfo?.prizeNum || currentBox?.prizeNum || 100} diamonds
                        </div>
                        <div className="text-xs font-semibold text-purple-300 mt-1">
                          {activeLotteryInfo?.prizePersonNum || currentBox?.prizePersonNum || 10} recipients
                        </div>
                        <div className="mt-3 inline-block px-3 py-1 rounded-full bg-slate-900/90 border border-purple-500/30 text-emerald-400 font-mono font-bold text-xs">
                          Draw in {(() => {
                            const rem = currentBox?.closingTimestamp
                              ? Math.max(0, Math.floor((new Date(currentBox.closingTimestamp).getTime() - currentTimeMs) / 1000))
                              : (currentBox?.remainingSeconds || 83);
                            return `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
                          })()}
                        </div>
                      </div>

                      {/* Multi-Account Selection Bar */}
                      <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-ink flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-teal-400" />
                            Select Accounts to Participate:
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const connectedIds = accounts.filter(a => a.connectionStatus === 'CONNECTED').map(a => a.id);
                              if (selectedLotteryAccountIds.length === connectedIds.length) {
                                setSelectedLotteryAccountIds([]);
                              } else {
                                setSelectedLotteryAccountIds(connectedIds);
                              }
                            }}
                            className="text-[11px] font-semibold text-teal-400 hover:text-teal-300"
                          >
                            {selectedLotteryAccountIds.length === accounts.filter(a => a.connectionStatus === 'CONNECTED').length ? 'Deselect All' : 'Select All Accounts'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {accounts.filter(a => a.connectionStatus === 'CONNECTED').map(acc => {
                            const isSelected = selectedLotteryAccountIds.length === 0 || selectedLotteryAccountIds.includes(acc.id);
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => {
                                  if (selectedLotteryAccountIds.includes(acc.id)) {
                                    setSelectedLotteryAccountIds(prev => prev.filter(id => id !== acc.id));
                                  } else {
                                    setSelectedLotteryAccountIds(prev => [...prev, acc.id]);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-mono flex items-center gap-1.5 border transition-all ${
                                  isSelected
                                    ? 'bg-teal-500/20 text-teal-300 border-teal-500/40 font-bold'
                                    : 'bg-slate-950 text-slate-500 border-slate-800'
                                }`}
                              >
                                <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-teal-400' : 'bg-slate-700'}`} />
                                @{acc.bigoId}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Condition / Task Item (LotteryJoinCondView) */}
                      <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-300 text-sm">
                              {currentBox?.condType === 2 ? '🔑' : (currentBox?.condType === 3 ? '🔄' : '💬')}
                            </div>
                            <div>
                              <div className="text-xs font-bold text-ink">
                                {currentBox?.condLabel || 'Say the password'}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {currentBox?.condType === 2
                                  ? 'Send gift key to participate'
                                  : (currentBox?.condType === 3 ? 'Share room to participate' : 'Say the password in chat to participate')}
                              </div>
                            </div>
                          </div>
                          {(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>PARTICIPATION_CONFIRMED</span>
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-xs font-mono font-bold">
                              NOT_SUBMITTED
                            </span>
                          )}
                        </div>

                        {!(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') && (
                          <div className="pt-2 flex gap-2">
                            <input
                              type="text"
                              value={passKeywordInput}
                              onChange={e => setPassKeywordInput(e.target.value)}
                              placeholder={currentBox?.condType === 2 ? "Key name (e.g. Lucky Key)" : "Word to enter..."}
                              className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-ink font-mono"
                            />
                            <button
                              onClick={() => handleParticipateMulti(currentBox?.actId || '', passKeywordInput)}
                              disabled={lotteryParticipating || !currentBox?.actId}
                              className="px-4 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs transition-all shadow"
                            >
                              {lotteryParticipating ? 'Validating...' : (currentBox?.condType === 2 ? 'Enter Key' : 'Enter Word')}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Android Button View (LotteryToolsButtonView) */}
                      <div className="space-y-2">
                        {(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') ? (
                          <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-1">
                            <div className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              <span>Upstream participation confirmed (AWAITING_DRAW_RESULT).</span>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleParticipateMulti(currentBox?.actId || '', passKeywordInput)}
                            disabled={lotteryParticipating || !currentBox?.actId}
                            className="w-full py-3.5 rounded-full bg-gradient-to-r from-teal-500 to-indigo-600 hover:from-teal-400 hover:to-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg transition-all"
                          >
                            {lotteryParticipating ? 'Validating...' : (currentBox?.condType === 2 ? '🔑 Request Join Draw (Requires Linkd Auth)' : '💬 Request Join Draw (Requires Linkd Auth)')}
                          </button>
                        )}
                        <div className="text-[10px] text-center font-mono text-slate-500">
                          Exact Android Source: sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog • Screenshot C
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left: Event Metadata */}
                    <div className="ds-card p-6 space-y-4">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <h4 className="font-bold text-ink text-sm">Authoritative Server Event Metadata</h4>
                        <span className="font-mono text-xs text-teal-300 font-bold bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                          URI 335855
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Broadcaster / Room</div>
                          <div className="text-ink font-bold">@{currentBox.broadcasterId || currentBox.sponsorName}</div>
                          <div className="text-slate-500 text-[10px]">Room #{currentBox.roomId}</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Total Announced Prize</div>
                          <div className="text-amber-300 font-bold text-base">{currentBox.prizeNum} {currentBox.prizeCurrency}</div>
                          <div className="text-slate-500 text-[10px]">{currentBox.prizePersonNum} Winning Slot(s)</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Draw Countdown</div>
                          <div className="text-emerald-400 font-bold text-base">
                            {currentBox.closingTimestamp
                              ? Math.max(0, Math.floor((new Date(currentBox.closingTimestamp).getTime() - currentTimeMs) / 1000))
                              : currentBox.remainingSeconds}s
                          </div>
                          <div className="text-slate-500 text-[10px]">Closes: {new Date(currentBox.closingTimestamp).toLocaleTimeString()}</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Condition Rule (APK 6.55.2)</div>
                          <div className="text-purple-300 font-bold">Type #{currentBox.condType}</div>
                          <div className="text-slate-300 text-[11px] truncate">{currentBox.condLabel}</div>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono space-y-1 text-slate-400">
                        <div>Activity ID: <span className="text-slate-200">{currentBox.actId}</span></div>
                        <div>Data Source: <span className="text-teal-300">{currentBox.dataSource}</span></div>
                        <div>TEE Security Packet Required: <span className="text-slate-200">{currentBox.requiresSecurityPacket ? 'YES (libanti.so)' : 'NO (Standard Lottery)'}</span></div>
                      </div>

                      <div className="pt-2">
                        <a
                          href={currentBox.officialParticipationUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => handleRecordLotteryNavigation(currentBox.id)}
                          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white shadow"
                        >
                          <span>Open Official Broadcast Room to Participate</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>

                    {/* Right: Account Selection & Eligibility Evaluation */}
                    <div className="ds-card p-6 space-y-4">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <h4 className="font-bold text-ink text-sm">Account Selection &amp; Condition Verification</h4>
                        {detailsEligibility && renderV5Badge(detailsEligibility.status)}
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="text-xs text-slate-400 block mb-1">Evaluate Eligibility for Account:</label>
                          <select
                            value={currentAccount?.id || ''}
                            onChange={e => {
                              setSelectedDetailsAccountId(e.target.value);
                              handleCheckDetailsEligibility(currentBox.id, e.target.value);
                            }}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-ink font-mono"
                          >
                            {accounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                @{acc.bigoId} ({acc.displayName}) • {acc.connectionStatus}
                              </option>
                            ))}
                            {accounts.length === 0 && (
                              <option value="">No Accounts Registered (Add in Accounts tab)</option>
                            )}
                          </select>
                        </div>

                        {currentAccount ? (
                          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-ink">@{currentAccount.bigoId}</span>
                              <span className="font-mono text-slate-400">UID: {currentAccount.uid || 'Pending'}</span>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-1.5 font-mono">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Condition Type:</span>
                                <span className="text-purple-300 font-bold">
                                  {currentBox.condType === 0 ? 'Free Entry (Presence in room)' :
                                   currentBox.condType === 1 ? 'Fans Group Badge (Join Fan Club)' :
                                   currentBox.condType === 2 ? 'Room Gift (Send required gift)' :
                                   currentBox.condType === 3 ? 'Share Stream (Social share)' :
                                   currentBox.condType === 4 ? 'Chat Keyword (Comment phrase)' : 'Custom Broadcaster Rule'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Web UserCenter Session:</span>
                                <span className={currentAccount.connectionStatus === 'CONNECTED' ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                                  {currentAccount.connectionStatus === 'CONNECTED' ? 'AUTHENTICATED' : currentAccount.connectionStatus}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Mobile Linkd Session:</span>
                                <span className="text-amber-400 font-mono text-[10px]">
                                  {currentAccount.mobileSessionAuthenticated ? 'AUTHENTICATED' : 'ATTESTATION REQUIRED (libanti.so)'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                                <span className="text-slate-400">Eligibility Verdict:</span>
                                <span className={`font-bold ${
                                  detailsEligibility?.eligibility === 'ELIGIBLE' ? 'text-emerald-400' :
                                  detailsEligibility?.eligibility === 'INELIGIBLE' ? 'text-rose-400' : 'text-amber-400'
                                }`}>
                                  {detailsEligibility?.eligibility || 'ELIGIBILITY_ESTIMATED'}
                                </span>
                              </div>
                            </div>

                            {detailsEligibility?.reason && (
                              <div className="text-[11px] text-slate-300 bg-slate-900/60 p-2.5 rounded border border-slate-800">
                                {detailsEligibility.reason}
                              </div>
                            )}

                            <div className="pt-1">
                              <button
                                onClick={() => handleCheckDetailsEligibility(currentBox.id, currentAccount.id)}
                                disabled={detailsEligibilityLoading}
                                className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-teal-300 border border-slate-700 flex items-center justify-center gap-1.5"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${detailsEligibilityLoading ? 'animate-spin' : ''}`} />
                                {detailsEligibilityLoading ? 'Checking...' : 'Re-verify Eligibility Upstream'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs text-amber-300 text-center">
                            Please add a BIGO account in the Accounts page to evaluate lottery eligibility.
                          </div>
                        )}

                        {/* 7-Stage Ledger Lifecycle Progression */}
                        <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                          <div className="font-bold text-xs text-ink">7-Stage Authoritative Reward Lifecycle:</div>
                          <div className="grid grid-cols-7 gap-1 text-[9px] font-mono text-center">
                            <div className="p-1 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">1. EVENT</div>
                            <div className="p-1 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">2. ELIGIBLE</div>
                            <div className={`p-1 rounded border ${currentBox.participationStatus === 'OFFICIAL_ROOM_OPENED_BY_USER' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>3. NAVIGATE</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">4. CLAIM</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">5. DRAW</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">6. CONFIRM</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">7. RECONCILE</div>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            Stages 4-7 require authoritative draw confirmation from BIGO's upstream server (`PSC_RoomLotteryPrizeNotify` URI `337135`). Zero diamonds are incremented locally.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                  </div>
                )}
              </div>


            );

}
