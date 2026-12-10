import React from 'react';
import { Tv, RefreshCw, Search, Gift, Radio, ExternalLink } from 'lucide-react';
import { LiveRoom, TreasureBox } from '../types';

export interface RoomsExplorerPanelProps {
  rooms: LiveRoom[];
  liveRooms: LiveRoom[];
  wsConnectedRooms: LiveRoom[];
  treasureBoxes: TreasureBox[];
  roomActionMessage: string | null;
  setRoomActionMessage: (msg: string | null) => void;
  roomSearchQuery: string;
  setRoomSearchQuery: (q: string) => void;
  newRoomId: string;
  setNewRoomId: (id: string) => void;
  discoveryLoading: boolean;
  handleDiscoverRooms: (e?: React.FormEvent) => void;
  handleAddVerifiedRoom: (e: React.FormEvent) => void;
  subscribingRoomId: string | null;
  handleSubscribeRoomWs: (roomIdOrId: string) => void;
  handleSelectLotteryForDetails: (boxId: string) => void;
  setActiveTab: (tab: string) => void;
  renderV5Badge: (status?: string | null) => React.ReactNode;
}

export default function RoomsExplorerPanel(props: RoomsExplorerPanelProps) {
  const {
    rooms,
    liveRooms,
    wsConnectedRooms,
    treasureBoxes,
    roomActionMessage,
    setRoomActionMessage,
    roomSearchQuery,
    setRoomSearchQuery,
    newRoomId,
    setNewRoomId,
    discoveryLoading,
    handleDiscoverRooms,
    handleAddVerifiedRoom,
    subscribingRoomId,
    handleSubscribeRoomWs,
    handleSelectLotteryForDetails,
    setActiveTab,
    renderV5Badge
  } = props;

  return (
            <div className="space-y-6">
              {/* Header Banner */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-ink flex items-center gap-2">
                      <Tv className="w-5 h-5 text-teal-400" />
                      LIVE Room Explorer &amp; Broadcast Stream Monitor
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                      Automated discovery and real-time monitoring of live broadcast rooms via the official BIGO directory API (<code className="text-teal-300 font-mono">vedioList/11</code>) and high-concurrency WebSocket stream pool (<code className="text-teal-300 font-mono">wss://wss.bigolive.tv/live/official/web</code>).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleDiscoverRooms}
                      disabled={discoveryLoading}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-medium text-xs shadow-md transition-all"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${discoveryLoading ? 'animate-spin' : ''}`} />
                      Discover Real LIVE Rooms
                    </button>
                  </div>
                </div>

                {/* Status KPI Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Total Monitored Rooms</p>
                    <p className="text-lg font-bold text-ink">{rooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Live Verified Rooms</p>
                    <p className="text-lg font-bold text-emerald-400">{liveRooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">WebSocket Connected</p>
                    <p className="text-lg font-bold text-teal-400">{wsConnectedRooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Active Fan Lotteries</p>
                    <p className="text-lg font-bold text-purple-400">{treasureBoxes.length}</p>
                  </div>
                </div>

                {/* Action Feedback Message */}
                {roomActionMessage && (
                  <div className="p-3 bg-teal-950/40 border border-teal-800/60 rounded-lg text-xs text-teal-300 flex items-center justify-between">
                    <span>{roomActionMessage}</span>
                    <button onClick={() => setRoomActionMessage(null)} className="text-teal-400 hover:text-teal-200">
                      &times;
                    </button>
                  </div>
                )}

                {/* Search and Manual Add Bar */}
                <div className="flex flex-col md:flex-row gap-3 pt-2 border-t border-slate-800">
                  <div className="flex-1 relative">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search rooms by Anchor Name, Topic, or Room ID..."
                      value={roomSearchQuery}
                      onChange={(e) => setRoomSearchQuery(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <form onSubmit={handleAddVerifiedRoom} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Enter verified Room ID..."
                      value={newRoomId}
                      onChange={(e) => setNewRoomId(e.target.value)}
                      className="w-48 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                    />
                    <button
                      type="submit"
                      disabled={discoveryLoading || !newRoomId.trim()}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 border border-slate-700 shrink-0"
                    >
                      Add Room
                    </button>
                  </form>
                </div>
              </div>

              {/* Rooms Grid */}
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Showing {rooms.filter(r => !roomSearchQuery || r.anchorName.toLowerCase().includes(roomSearchQuery.toLowerCase()) || r.roomId.includes(roomSearchQuery) || r.title.toLowerCase().includes(roomSearchQuery.toLowerCase())).length} of {rooms.length} monitored rooms</span>
                  <span className="font-mono text-[11px]">Directory Poll: 15s | WS Keepalive: PING/PONG</span>
                </div>

                {rooms.length === 0 ? (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
                    <Tv className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">No Monitored Rooms in Pool</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Click "Discover Real LIVE Rooms" above to automatically pull active broadcasters from BIGO's official web directory API.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rooms
                      .filter(r => !roomSearchQuery || r.anchorName.toLowerCase().includes(roomSearchQuery.toLowerCase()) || r.roomId.includes(roomSearchQuery) || r.title.toLowerCase().includes(roomSearchQuery.toLowerCase()))
                      .map((room) => {
                        const hasActiveLottery = treasureBoxes.some(b => b.roomId === room.roomId);
                        const isSubscribing = subscribingRoomId === room.roomId;

                        return (
                          <div
                            key={room.id}
                            className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl p-4 flex flex-col justify-between space-y-4 transition-all"
                          >
                            <div className="space-y-3">
                              {/* Top Bar: Anchor Info & Badges */}
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <img
                                    src={room.anchorAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=face'}
                                    alt={room.anchorName}
                                    className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0"
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.display = 'none';
                                    }}
                                  />
                                  <div className="min-w-0">
                                    <h4 className="font-bold text-sm text-ink truncate">{room.anchorName || room.broadcasterId}</h4>
                                    <p className="text-xs text-slate-400 font-mono">Room ID: {room.roomId}</p>
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                  {renderV5Badge(room.isLive ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                                  {hasActiveLottery && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40 animate-pulse">
                                      <Gift className="w-2.5 h-2.5" />
                                      LOTTERY ACTIVE
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Title / Topic */}
                              <div className="bg-slate-950/60 rounded-lg p-2.5 border border-slate-800/80">
                                <p className="text-xs text-slate-300 font-medium line-clamp-1">
                                  {room.title || room.topic || 'Official Live Stream'}
                                </p>
                                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 font-mono">
                                  <span>Viewers: <strong className="text-ink">{room.viewerCount ? room.viewerCount.toLocaleString() : 'Active'}</strong></span>
                                  <span>WS: <span className={room.wsConnectionState === 'CONNECTED' ? 'text-teal-400' : 'text-slate-500'}>{room.wsConnectionState || 'IDLE'}</span></span>
                                </div>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                              <button
                                onClick={() => handleSubscribeRoomWs(room.roomId)}
                                disabled={isSubscribing}
                                className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                                  room.wsConnectionState === 'CONNECTED'
                                    ? 'bg-teal-950/40 text-teal-300 border-teal-800/60 hover:bg-teal-900/50'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                                }`}
                              >
                                <Radio className={`w-3 h-3 ${isSubscribing ? 'animate-spin' : ''}`} />
                                {room.wsConnectionState === 'CONNECTED' ? 'Reconnect WS' : 'Connect Stream'}
                              </button>
                              {hasActiveLottery ? (
                                <button
                                  onClick={() => {
                                    const box = treasureBoxes.find(b => b.roomId === room.roomId);
                                    if (box) handleSelectLotteryForDetails(box.id);
                                    else setActiveTab('lottery');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-sm flex items-center gap-1"
                                >
                                  <Gift className="w-3 h-3" />
                                  View Lottery
                                </button>
                              ) : (
                                <a
                                  href={`https://www.bigo.tv/${room.roomId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                                  title="Open Official Web Room"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>


            </div>

  );
}
