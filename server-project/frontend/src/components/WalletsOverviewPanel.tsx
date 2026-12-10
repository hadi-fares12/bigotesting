import React from 'react';
import { WalletBalance, RewardLedgerRecord } from '../types';

export interface WalletsOverviewPanelProps {
  balances: WalletBalance[];
  rewardLedger: RewardLedgerRecord[];
  renderV5Badge: (status?: string | null) => React.ReactNode;
}

export default function WalletsOverviewPanel(props: WalletsOverviewPanelProps) {
  const { balances, rewardLedger, renderV5Badge } = props;

  return (
            <div className="space-y-6">
              {/* Independently Verified Currency Balances */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">Independently Verified Multi-Currency Balances</h3>
                    <p className="text-xs text-slate-400">
                      Diamonds and Beans are stored and verified separately. Studio Beans (`getUserInfoStudioRES.data.bean`) are never converted into spendable Diamonds, and local game/lottery calculations never increment balances.
                    </p>
                  </div>
                  {renderV5Badge(balances.some(b => b.externalStatus === 'LIVE_VERIFIED') ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED')}
                </div>

                {balances.length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-950 border border-slate-800 text-center text-sm font-mono text-amber-300">
                    WALLET VERIFICATION UNAVAILABLE — REAL WALLET BALANCE UNAVAILABLE
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {balances.map(bal => (
                      <div key={bal.id} className="p-5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200">
                            @{bal.bigoId} • Currency: {bal.currency}
                          </span>
                          {renderV5Badge(bal.externalStatus)}
                        </div>

                        <div className={`text-2xl font-bold font-mono ${
                          bal.currency === 'DIAMONDS' ? 'text-indigo-300' : 'text-amber-300'
                        }`}>
                          {bal.displayValue}
                        </div>

                        <div className="space-y-1 text-xs font-mono text-slate-400 pt-2 border-t border-slate-900">
                          <div>Source: <span className="text-slate-300">{bal.verificationSource || 'None'}</span></div>
                          <div>Public Profile Data: <span className="text-slate-300">{bal.isPublicProfileData ? 'YES (Public Studio Field)' : 'NO (Authenticated Account Only)'}</span></div>
                          <div>Spendable in Rooms: <span className="text-slate-300">{bal.spendableInRooms ? 'YES' : 'NO (Received Creator Beans)'}</span></div>
                          <div>Verified At: <span className="text-slate-300">{bal.lastVerifiedAt ? new Date(bal.lastVerifiedAt).toLocaleString() : 'N/A'}</span></div>
                        </div>

                        {bal.notes && (
                          <p className="text-xs text-slate-400 bg-slate-900/70 p-2.5 rounded border border-slate-800/80">
                            {bal.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>



              {/* Confirmed Reward History Ledger */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">Authoritative Reward History Ledger ({rewardLedger.length})</h3>
                    <p className="text-xs text-slate-400">
                      Only rewards confirmed by an upstream BIGO server response (`PSC_RoomLotteryPrizeNotify` URI `337135` / `URI 480239`) are recorded.
                    </p>
                  </div>
                  {renderV5Badge(rewardLedger.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                </div>

                {rewardLedger.length === 0 ? (
                  <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-1">
                    <div className="text-sm font-bold text-slate-300">
                      DATA UNAVAILABLE — 0 Confirmed Reward Receipts
                    </div>
                    <p className="text-xs text-slate-400">
                      All synthetic `TX_AUTO_` reward records have been removed. Rewards appear here only when confirmed by an authoritative BIGO server notification.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {rewardLedger.map(rec => (
                      <div key={rec.id} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs font-mono">
                        <div>
                          <span className="text-teal-300 font-bold">@{rec.bigoId}</span> • ActID: {rec.actId} • +{rec.confirmedReward} {rec.currencyType}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400">{rec.dataSource}</span>
                          {renderV5Badge(rec.externalStatus)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>


            </div>

  );
}
