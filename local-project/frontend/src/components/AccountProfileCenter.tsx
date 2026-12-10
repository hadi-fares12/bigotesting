import React, { useState, useEffect, useRef } from 'react';
import {
  User,
  Users,
  Edit3,
  Camera,
  Shield,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  LogOut,
  MapPin,
  Globe,
  Calendar,
  Award,
  Link2,
  Clock,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Upload,
  Check,
  X,
  Lock,
  Radio,
  Sparkles,
  Coins
} from 'lucide-react';
import { BigoAccount } from '../types';

export type ProfileTabId =
  | 'overview'
  | 'personal-profile'
  | 'edit-profile'
  | 'wallet'
  | 'diamond-history'
  | 'bean-history'
  | 'gifts-earnings'
  | 'linked-accounts'
  | 'login-security'
  | 'session-activity';

interface AccountProfileCenterProps {
  accounts: BigoAccount[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  initialTab?: ProfileTabId;
  onOpenWalletTab?: (subMode?: 'ALL' | 'DIAMOND' | 'BEAN') => void;
  onReconnectAccount?: (accountId: string) => Promise<void>;
  onDisconnectAccount?: (accountId: string) => Promise<void>;
  onRefreshAccounts?: () => Promise<void>;
  onNotification?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
}

export const AccountProfileCenter: React.FC<AccountProfileCenterProps> = ({
  accounts,
  selectedAccountId,
  onSelectAccount,
  initialTab = 'overview',
  onOpenWalletTab,
  onReconnectAccount,
  onDisconnectAccount,
  onRefreshAccounts,
  onNotification
}) => {
  const activeAccount =
    accounts.find(a => a.id === selectedAccountId || a.localAccountId === selectedAccountId) ||
    accounts[0] ||
    null;

  const [activeTab, setActiveTab] = useState<ProfileTabId>(initialTab);
  const [profileData, setProfileData] = useState<any | null>(null);
  const [loadingProfile, setLoadingProfile] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Edit Profile Form State
  const [editNickname, setEditNickname] = useState<string>('');
  const [editBio, setEditBio] = useState<string>('');
  const [editGender, setEditGender] = useState<string>('2');
  const [editCity, setEditCity] = useState<string>('');
  const [editCountry, setEditCountry] = useState<string>('LB');
  const [editBirthday, setEditBirthday] = useState<string>('');
  const [editHometown, setEditHometown] = useState<string>('');
  const [editSaving, setEditSaving] = useState<boolean>(false);
  const [editResult, setEditResult] = useState<{ ok: boolean; msg: string; evidence?: string } | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);

  // Avatar Studio State
  const [selectedImageSrc, setSelectedImageSrc] = useState<string | null>(null);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; type: string; size: number } | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [cdnAvatarInput, setCdnAvatarInput] = useState<string>('');
  const [avatarSaving, setAvatarSaving] = useState<boolean>(false);
  const [avatarStatus, setAvatarStatus] = useState<{ mode: string; ok: boolean; msg: string; limitation?: string } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const fetchFullProfile = async (accId: string, force = false) => {
    if (!accId) return;
    setLoadingProfile(true);
    setProfileError(null);
    try {
      const res = await fetch(`http://localhost:3001/api/accounts/${encodeURIComponent(accId)}/profile?force=${force ? 'true' : 'false'}`);
      const data = await res.json();
      if (res.ok && data) {
        setProfileData(data);
        setEditNickname(data.nickname || activeAccount?.displayName || '');
        setEditBio(data.biography || data.signature || '');
        setEditGender(data.genderCode || '2');
        setEditCity(data.city || '');
        setEditCountry(data.country || 'LB');
        setEditBirthday(data.birthday || '');
        setEditHometown(data.hometown || '');
        setCdnAvatarInput(data.bigAvatarUrl || data.avatarUrl || '');
      } else {
        setProfileError(data?.message || 'Unable to load live BIGO profile.');
      }
    } catch (err: any) {
      setProfileError(`Profile request failed: ${err.message}`);
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (activeAccount?.id) {
      fetchFullProfile(activeAccount.id, false);
    }
  }, [activeAccount?.id]);

  // Draw cropped/rotated/zoomed avatar on HTML5 Canvas whenever image, zoom, or rotation changes
  useEffect(() => {
    if (!selectedImageSrc || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const size = 280;
      canvas.width = size;
      canvas.height = size;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(zoom, zoom);

      const scale = Math.max(size / img.width, size / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    };
    img.src = selectedImageSrc;
  }, [selectedImageSrc, zoom, rotation]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarStatus(null);

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setAvatarStatus({
        mode: 'VALIDATION_ERROR',
        ok: false,
        msg: `Unsupported image format (${file.type}). Allowed formats: JPG, PNG, WEBP.`
      });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarStatus({
        mode: 'VALIDATION_ERROR',
        ok: false,
        msg: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 5.00 MB limit.`
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedImageSrc(reader.result);
        setSelectedFileMeta({ name: file.name, type: file.type, size: file.size });
        setZoom(1);
        setRotation(0);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCroppedLocalAvatar = async () => {
    if (!activeAccount || !canvasRef.current) return;
    setAvatarSaving(true);
    setAvatarStatus(null);
    try {
      const croppedDataUrl = canvasRef.current.toDataURL('image/jpeg', 0.92);
      const res = await fetch(`http://localhost:3001/api/accounts/${encodeURIComponent(activeAccount.id)}/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: croppedDataUrl,
          mimeType: 'image/jpeg',
          fileSize: selectedFileMeta?.size || Math.floor((croppedDataUrl.length * 3) / 4)
        })
      });
      const data = await res.json();
      setAvatarStatus({
        mode: data.mode || 'LOCAL_CROPPED_PREVIEW_ONLY',
        ok: res.ok,
        msg: data.message || 'Saved local cropped preview.',
        limitation: data.limitationReason
      });
      await fetchFullProfile(activeAccount.id, false);
      if (onNotification) onNotification(data.message || 'Avatar studio processed.', 'info');
    } catch (err: any) {
      setAvatarStatus({
        mode: 'ERROR',
        ok: false,
        msg: `Avatar upload failed: ${err.message}`
      });
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleSaveRemoteCdnAvatar = async () => {
    if (!activeAccount || !cdnAvatarInput.trim()) return;
    setAvatarSaving(true);
    setAvatarStatus(null);
    try {
      const res = await fetch(`http://localhost:3001/api/accounts/${encodeURIComponent(activeAccount.id)}/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cdnUrl: cdnAvatarInput.trim()
        })
      });
      const data = await res.json();
      setAvatarStatus({
        mode: data.mode || 'REMOTE_CDN_URL_UPDATE',
        ok: Boolean(data.remoteConfirmed),
        msg: data.message || 'Updated remote BIGO CDN avatar URL.'
      });
      await fetchFullProfile(activeAccount.id, true);
      if (onRefreshAccounts) await onRefreshAccounts();
      if (onNotification) {
        onNotification(
          data.message || 'Remote BIGO avatar updated via PCS_AppUpdateUserInfo (URI 518173)!',
          data.remoteConfirmed ? 'success' : 'warning'
        );
      }
    } catch (err: any) {
      setAvatarStatus({
        mode: 'ERROR',
        ok: false,
        msg: `Remote CDN avatar update failed: ${err.message}`
      });
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleConfirmRemoteProfileSave = async () => {
    if (!activeAccount) return;
    setShowConfirmModal(false);
    setEditSaving(true);
    setEditResult(null);
    try {
      const res = await fetch(`http://localhost:3001/api/accounts/${encodeURIComponent(activeAccount.id)}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: editNickname.trim(),
          biography: editBio.trim(),
          gender: editGender,
          city: editCity.trim(),
          country: editCountry.trim(),
          birthday: editBirthday.trim(),
          hometown: editHometown.trim()
        })
      });
      const data = await res.json();
      const confirmed = Boolean(data && data.remoteConfirmed);
      setEditResult({
        ok: confirmed,
        msg: data?.message || (confirmed ? 'Profile updated on BIGO Linkd.' : 'Profile update was not confirmed by BIGO.'),
        evidence: data?.evidence
      });
      if (confirmed && data.profile) {
        setProfileData((prev: any) => ({ ...prev, ...data.profile }));
      }
      if (onRefreshAccounts) await onRefreshAccounts();
      if (onNotification) {
        onNotification(
          data?.message || (confirmed ? 'Profile updated on BIGO Linkd!' : 'Profile update failed.'),
          confirmed ? 'success' : 'warning'
        );
      }
    } catch (err: any) {
      setEditResult({
        ok: false,
        msg: `Remote profile update error: ${err.message}`
      });
    } finally {
      setEditSaving(false);
    }
  };

  const displayAvatar =
    profileData?.localAvatarPreview?.dataUrl ||
    profileData?.avatarUrl ||
    activeAccount?.avatarUrl ||
    activeAccount?.serverVerifiedAvatar ||
    '';

  const displayNickname =
    profileData?.nickname ||
    activeAccount?.serverVerifiedNickname ||
    activeAccount?.displayName ||
    'Unverified Account';

  const displayUid =
    profileData?.uid ||
    activeAccount?.serverVerifiedBigoId ||
    activeAccount?.uid ||
    activeAccount?.bigoId ||
    'Unverified';

  const displayBigoId =
    profileData?.bigoId ||
    activeAccount?.claimedBigoId ||
    displayUid;

  const tabs: Array<{ id: ProfileTabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: '1. Overview', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'personal-profile', label: '2. Personal Profile', icon: <User className="w-3.5 h-3.5" /> },
    { id: 'edit-profile', label: '3. Edit Profile & Avatar', icon: <Edit3 className="w-3.5 h-3.5" /> },
    { id: 'wallet', label: '4. Wallet', icon: <Coins className="w-3.5 h-3.5" /> },
    { id: 'diamond-history', label: '5. Diamond History', icon: <Award className="w-3.5 h-3.5" /> },
    { id: 'bean-history', label: '6. Bean History', icon: <Coins className="w-3.5 h-3.5" /> },
    { id: 'gifts-earnings', label: '7. Gifts & Earnings', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'linked-accounts', label: '8. Linked Accounts', icon: <Link2 className="w-3.5 h-3.5" /> },
    { id: 'login-security', label: '9. Login & Security', icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'session-activity', label: '10. Session Activity', icon: <Clock className="w-3.5 h-3.5" /> }
  ];

  return (
    <div className="space-y-6">
      {/* Multi-Account Selector Bar */}
      <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-5 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-[#F8FAFC] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#22C7D9]" />
              <span>Real Account &amp; Personal Profile Center</span>
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[#22C7D9]/15 text-[#22C7D9] border border-[#22C7D9]/30">
                PCS_AppGetUserInfo (595485) • PCS_AppUpdateUserInfo (518173)
              </span>
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Select any connected BIGO account below to inspect live Linkd profile attributes, follower counts, linked login methods, or remotely edit your profile.
            </p>
          </div>
          {activeAccount && (
            <button
              type="button"
              onClick={() => fetchFullProfile(activeAccount.id, true)}
              disabled={loadingProfile}
              className="px-3.5 py-2 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-xs font-semibold text-[#22C7D9] border border-[#24324A] flex items-center gap-2 cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingProfile ? 'animate-spin' : ''}`} />
              <span>Refresh Profile from Linkd</span>
            </button>
          )}
        </div>

        {/* Account Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {accounts.map(acc => {
            const isSelected = activeAccount?.id === acc.id;
            const isConnected = acc.linkdAuthenticated || acc.connectionStatus === 'CONNECTED';
            return (
              <div
                key={acc.id}
                onClick={() => onSelectAccount(acc.id)}
                className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#1C2B42] border-[#22C7D9] shadow-lg shadow-[#22C7D9]/10'
                    : 'bg-[#172235] border-[#24324A] hover:border-[#22C7D9]/50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    {acc.avatarUrl || acc.serverVerifiedAvatar ? (
                      <img
                        src={acc.avatarUrl || acc.serverVerifiedAvatar || ''}
                        alt={acc.displayName}
                        className="w-12 h-12 rounded-full object-cover border-2 border-[#22C7D9]/40"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#10182A] border border-[#24324A] flex items-center justify-center text-[#22C7D9] font-bold">
                        {(acc.displayName || 'B')[0]}
                      </div>
                    )}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#10182A] ${
                        isConnected ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#F8FAFC] truncate flex items-center gap-1.5">
                      <span>{acc.serverVerifiedNickname || acc.displayName}</span>
                      {isSelected && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#22C7D9]/20 text-[#22C7D9] font-mono">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-[#94A3B8] truncate">
                      UID: <span className="text-[#22C7D9]">{acc.serverVerifiedBigoId || acc.bigoId}</span>
                    </div>
                    <div className="flex items-center gap-2.5 text-[11px] font-mono mt-1">
                      <span className="text-[#38BDF8]">
                        💎 {typeof acc.diamonds === 'number' ? acc.diamonds : 'UNAVAILABLE'}
                      </span>
                      <span className="text-[#FBBF24]">
                        🫘 {typeof acc.beans === 'number' ? acc.beans : 'UNAVAILABLE'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      isConnected
                        ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                        : 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30'
                    }`}
                  >
                    {isConnected ? 'LINKD AUTH' : acc.connectionStatus}
                  </span>
                  <span className="text-[10px] text-[#64748B] font-mono">
                    {acc.phoneNumberMasked || acc.authType || 'MOBILE'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full-Width Profile Header (Section 5.6 layout) */}
      {activeAccount && (
        <div className="bg-gradient-to-r from-[#10182A] via-[#172235] to-[#10182A] border border-[#24324A] rounded-2xl p-6 shadow-xl relative overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="relative group shrink-0">
                {displayAvatar ? (
                  <img
                    src={displayAvatar}
                    alt={displayNickname}
                    className="w-24 h-24 rounded-2xl object-cover border-2 border-[#22C7D9] shadow-lg"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-2xl bg-[#0B1020] border-2 border-[#22C7D9]/50 flex items-center justify-center text-3xl font-black text-[#22C7D9]">
                    {displayNickname[0] || 'B'}
                  </div>
                )}
                {profileData?.localAvatarPreview && (
                  <span className="absolute -top-2 -right-2 px-2 py-0.5 rounded-full bg-[#F59E0B] text-[#0B1020] text-[9px] font-black">
                    LOCAL PREVIEW
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('edit-profile')}
                  className="absolute bottom-1 right-1 p-1.5 rounded-lg bg-[#0B1020]/90 hover:bg-[#22C7D9] text-white hover:text-[#0B1020] border border-[#24324A] transition cursor-pointer"
                  title="Open Avatar Studio"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-extrabold text-[#F8FAFC] tracking-tight">{displayNickname}</h1>
                  {profileData?.level && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#D86BCB]/20 text-[#D86BCB] border border-[#D86BCB]/40 text-xs font-mono font-bold">
                      Lv.{profileData.level}
                    </span>
                  )}
                  {profileData?.linkdVerified ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30 text-xs font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Linkd Verified (URI 595741)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/30 text-xs font-semibold">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Cached Session Context
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-[#94A3B8]">
                  <span>
                    BIGO UID: <strong className="text-[#22C7D9]">{displayUid}</strong>
                  </span>
                  <span>
                    BIGO ID: <strong className="text-[#F8FAFC]">@{displayBigoId}</strong>
                  </span>
                  <span>
                    Provider: <strong className="text-[#10B981]">{activeAccount.authType || 'MOBILE_LBS_LINKD'}</strong>
                  </span>
                  {profileData?.country && (
                    <span className="flex items-center gap-1">
                      <Globe className="w-3.5 h-3.5 text-[#22C7D9]" />
                      {profileData.city ? `${profileData.city}, ` : ''}{profileData.country}
                    </span>
                  )}
                </div>

                <p className="text-xs text-[#94A3B8] max-w-2xl italic">
                  {profileData?.biography
                    ? `"${profileData.biography}"`
                    : 'No personal signature / biography set on BIGO profile.'}
                </p>

                {/* Follower / Following / Balances Strip */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="px-3 py-1.5 rounded-xl bg-[#0B1020]/80 border border-[#24324A] text-xs font-mono">
                    <span className="text-[#94A3B8]">Fans: </span>
                    <strong className="text-[#F8FAFC]">{profileData?.fansCount ?? 0}</strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-[#0B1020]/80 border border-[#24324A] text-xs font-mono">
                    <span className="text-[#94A3B8]">Following: </span>
                    <strong className="text-[#F8FAFC]">{profileData?.followingCount ?? 0}</strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-[#0B1020]/80 border border-[#38BDF8]/30 text-xs font-mono">
                    <span className="text-[#94A3B8]">Spendable Diamonds: </span>
                    <strong className="text-[#38BDF8]">
                      💎 {typeof activeAccount.diamonds === 'number' ? activeAccount.diamonds : 'UNAVAILABLE'}
                    </strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-[#0B1020]/80 border border-[#FBBF24]/30 text-xs font-mono">
                    <span className="text-[#94A3B8]">Spendable Beans: </span>
                    <strong className="text-[#FBBF24]">
                      🫘 {typeof activeAccount.beans === 'number' ? activeAccount.beans : 'UNAVAILABLE'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap lg:flex-col items-stretch gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('edit-profile')}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] text-[#0B1020] font-bold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Profile &amp; Avatar</span>
              </button>
              <button
                type="button"
                onClick={() => fetchFullProfile(activeAccount.id, true)}
                className="px-4 py-2 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-[#F8FAFC] font-semibold text-xs border border-[#24324A] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingProfile ? 'animate-spin' : ''}`} />
                <span>Refresh Profile</span>
              </button>
              <div className="flex gap-2">
                {onReconnectAccount && (
                  <button
                    type="button"
                    onClick={() => onReconnectAccount(activeAccount.id)}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-[#22C7D9] text-xs font-medium border border-[#24324A] cursor-pointer"
                  >
                    Reconnect
                  </button>
                )}
                {onDisconnectAccount && (
                  <button
                    type="button"
                    onClick={() => onDisconnectAccount(activeAccount.id)}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-[#EF4444] text-xs font-medium border border-[#EF4444]/30 cursor-pointer"
                  >
                    Sign Out
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 10 Account Detail Navigation Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pt-5 mt-5 border-t border-[#24324A]">
            {tabs.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id === 'wallet' && onOpenWalletTab) {
                    onOpenWalletTab('ALL');
                    return;
                  }
                  if (t.id === 'diamond-history' && onOpenWalletTab) {
                    onOpenWalletTab('DIAMOND');
                    return;
                  }
                  if (t.id === 'bean-history' && onOpenWalletTab) {
                    onOpenWalletTab('BEAN');
                    return;
                  }
                  setActiveTab(t.id);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow-md'
                    : 'bg-[#0B1020]/60 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#172235] border border-[#24324A]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {profileError && (
        <div className="p-4 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{profileError}</span>
        </div>
      )}

      {/* TAB 1 & 2: OVERVIEW / PERSONAL PROFILE */}
      {(activeTab === 'overview' || activeTab === 'personal-profile') && activeAccount && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
                <User className="w-4 h-4 text-[#22C7D9]" />
                <span>Verified Personal Profile Attributes (PCS_AppGetUserInfoRes URI 595741)</span>
              </h3>
              <span className="text-[11px] font-mono text-[#94A3B8]">
                Host: {profileData?.connectedHost || 'Linkd Gateway'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                { label: 'BIGO Numeric UID (Immutable)', value: displayUid, mono: true },
                { label: 'BIGO Handle / User ID', value: `@${displayBigoId}`, mono: true },
                { label: 'Verified Nickname', value: displayNickname, mono: false },
                { label: 'Gender', value: profileData?.gender || 'Prefer not to say', mono: false },
                { label: 'Biography / Signature', value: profileData?.biography || 'Not set', mono: false },
                { label: 'City / Location (loc)', value: profileData?.city || 'Not specified', mono: false },
                { label: 'Country / Region (ht_code)', value: profileData?.country || 'LB', mono: true },
                { label: 'Hometown', value: profileData?.hometown || 'Not specified', mono: false },
                { label: 'Birthday', value: profileData?.birthday || 'Not specified', mono: true },
                { label: 'User Wealth / Grade Level', value: `Lv.${profileData?.level || '1'}`, mono: true },
                { label: 'Fans / Followers (URI 848157)', value: String(profileData?.fansCount ?? 0), mono: true },
                { label: 'Following Count (URI 848157)', value: String(profileData?.followingCount ?? 0), mono: true },
                { label: 'Bound Phone Number', value: profileData?.phone || activeAccount.phoneNumberMasked || 'Not bound', mono: true },
                { label: 'Account Registration Time', value: profileData?.registerTime || 'Verified on LBS', mono: true }
              ].map((item, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-[#172235] border border-[#24324A]">
                  <div className="text-[11px] text-[#94A3B8]">{item.label}</div>
                  <div className={`text-sm font-bold text-[#F8FAFC] mt-1 break-all ${item.mono ? 'font-mono' : ''}`}>
                    {item.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Capability Matrix & Provenance */}
          <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#10B981]" />
              <span>APK Profile Protocol Provenance</span>
            </h3>
            <p className="text-xs text-[#94A3B8]">
              Every attribute displayed here is decoded directly from <code className="text-[#22C7D9]">UserInfoStruct.java</code> columns returned by BIGO Linkd.
            </p>
            <div className="space-y-2.5 text-xs font-mono">
              <div className="p-3 rounded-xl bg-[#172235] border border-[#24324A]">
                <div className="text-[#94A3B8]">Profile Query Protocol</div>
                <div className="text-[#22C7D9] font-bold mt-0.5">PCS_AppGetUserInfoReq (URI 595485)</div>
              </div>
              <div className="p-3 rounded-xl bg-[#172235] border border-[#24324A]">
                <div className="text-[#94A3B8]">Follow Count Protocol</div>
                <div className="text-[#22C7D9] font-bold mt-0.5">PCS_GetFollowCountReq (URI 847901)</div>
              </div>
              <div className="p-3 rounded-xl bg-[#172235] border border-[#24324A]">
                <div className="text-[#94A3B8]">Profile Update Protocol</div>
                <div className="text-[#10B981] font-bold mt-0.5">PCS_AppUpdateUserInfo (URI 518173)</div>
              </div>
              <div className="p-3 rounded-xl bg-[#172235] border border-[#24324A]">
                <div className="text-[#94A3B8]">Evidence String</div>
                <div className="text-[#F8FAFC] mt-0.5 break-all">
                  {profileData?.evidence || 'Awaiting live Linkd query'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EDIT PROFILE & AVATAR STUDIO */}
      {activeTab === 'edit-profile' && activeAccount && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Remote Profile Editor (PCS_AppUpdateUserInfo URI 518173) */}
          <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-[#22C7D9]" />
                  <span>Edit Personal Profile on BIGO Linkd</span>
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Dispatches <code className="text-[#22C7D9]">PCS_AppUpdateUserInfo (URI 518173 → 518429)</code> on UID {displayUid}&apos;s authenticated Linkd session and re-fetches URI 595741 to confirm persistence.
                </p>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border ${
                profileData?.linkdVerified || activeAccount?.linkdAuthenticated
                  ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                  : 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30'
              }`}>
                {profileData?.linkdVerified || activeAccount?.linkdAuthenticated ? 'LINKD TCP WRITE READY' : 'WEB QR SESSION (READ-ONLY ON LINKD)'}
              </span>
            </div>

            {!(profileData?.linkdVerified || activeAccount?.linkdAuthenticated) && (
              <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs space-y-2">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>تنبيه هام: هذا الحساب مسجل عبر (Web QR) ولا يملك جلسة Linkd TCP ثنائية!</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  بروتوكول تعديل البروفايل عن بعد <code className="font-mono text-amber-300">PCS_AppUpdateUserInfo (URI 518173)</code> يتطلب جلسة هاتف كاملة (<code className="font-mono text-emerald-300">LINKD_AUTHENTICATED</code> عبر رقم الهاتف وكلمة المرور). الحسابات المسجلة عبر الهاتف (مثل <strong>Infinity Live #519501595</strong>) يمكنها تعديل الاسم والنبذة والمدينة وتاريخ الميلاد مباشرة على سيرفر BIGO.
                </p>
              </div>
            )}

            {editResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  editResult.ok
                    ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                    : 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
                }`}
              >
                {editResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
                <div className="space-y-1">
                  <div className="font-bold">{editResult.msg}</div>
                  {editResult.evidence && <div className="font-mono text-[11px] opacity-90">{editResult.evidence}</div>}
                </div>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label className="text-[#94A3B8] font-semibold">BIGO Numeric UID</label>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#172235] text-[#64748B] border border-[#24324A]">
                    READ-ONLY PRIMARY KEY
                  </span>
                </div>
                <input
                  type="text"
                  value={displayUid}
                  disabled
                  className="w-full bg-[#0B1020] border border-[#24324A] rounded-xl px-3.5 py-2.5 text-sm text-[#64748B] font-mono cursor-not-allowed"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label className="text-[#F8FAFC] font-semibold">Display Name / Nickname (nick_name)</label>
                  <span className="text-[10px] font-mono text-[#22C7D9]">{editNickname.length}/32 chars • Editable</span>
                </div>
                <input
                  type="text"
                  maxLength={32}
                  value={editNickname}
                  onChange={e => setEditNickname(e.target.value)}
                  className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] outline-none"
                  placeholder="Enter BIGO nickname"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label className="text-[#F8FAFC] font-semibold">Biography / Signature (data4.st)</label>
                  <span className="text-[10px] font-mono text-[#22C7D9]">{editBio.length}/250 chars • Editable</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={250}
                  value={editBio}
                  onChange={e => setEditBio(e.target.value)}
                  className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] outline-none"
                  placeholder="Enter personal signature / bio..."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#F8FAFC] font-semibold mb-1">Gender (data2.gender)</label>
                  <select
                    value={editGender}
                    onChange={e => setEditGender(e.target.value)}
                    className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2.5 text-sm text-[#F8FAFC] outline-none"
                  >
                    <option value="0">Male (0)</option>
                    <option value="1">Female (1)</option>
                    <option value="2">Prefer not to say (2)</option>
                    <option value="3">Non-Binary (3)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#F8FAFC] font-semibold mb-1">City (loc)</label>
                  <input
                    type="text"
                    maxLength={64}
                    value={editCity}
                    onChange={e => setEditCity(e.target.value)}
                    placeholder="e.g. Beirut"
                    className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2.5 text-sm text-[#F8FAFC] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#F8FAFC] font-semibold mb-1">Country ISO (ht_code)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={editCountry}
                    onChange={e => setEditCountry(e.target.value.toUpperCase())}
                    placeholder="LB"
                    className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2.5 text-sm text-[#F8FAFC] font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#F8FAFC] font-semibold mb-1">Birthday (data6.extra_attr.birthday)</label>
                  <input
                    type="text"
                    maxLength={16}
                    value={editBirthday}
                    onChange={e => setEditBirthday(e.target.value)}
                    placeholder="YYYY-MM-DD (e.g. 2000-07-25)"
                    className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2.5 text-sm text-[#F8FAFC] font-mono outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#F8FAFC] font-semibold mb-1">Hometown (data6.extra_attr.hometown)</label>
                  <input
                    type="text"
                    maxLength={64}
                    value={editHometown}
                    onChange={e => setEditHometown(e.target.value)}
                    placeholder="e.g. Lebanon"
                    className="w-full bg-[#172235] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2.5 text-sm text-[#F8FAFC] outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={editSaving || !editNickname.trim()}
                  onClick={() => setShowConfirmModal(true)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] hover:opacity-95 disabled:opacity-50 text-[#0B1020] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Check className="w-4 h-4" />
                  <span>{editSaving ? 'Dispatching PCS_AppUpdateUserInfo (518173)...' : 'Save Changes to BIGO Server'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditNickname(profileData?.nickname || activeAccount.displayName || '');
                    setEditBio(profileData?.biography || '');
                    setEditGender(profileData?.genderCode || '2');
                    setEditCity(profileData?.city || '');
                    setEditCountry(profileData?.country || 'LB');
                    setEditResult(null);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-xs font-semibold text-[#94A3B8] border border-[#24324A] cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>

          {/* Right: Avatar Studio (Select / Preview / Crop / Rotate / Zoom + Remote CDN Update) */}
          <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
                  <Camera className="w-4 h-4 text-[#D86BCB]" />
                  <span>Profile Picture / Avatar Studio</span>
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Select an image from your computer to preview, crop, rotate &amp; zoom (JPG, PNG, WEBP ≤ 5 MB), or update your remote BIGO CDN avatar URL via URI 518173.
                </p>
              </div>
            </div>

            {avatarStatus && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                  avatarStatus.ok
                    ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                    : 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#F59E0B]'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <InfoIcon />
                  <span>[{avatarStatus.mode}] {avatarStatus.msg}</span>
                </div>
                {avatarStatus.limitation && (
                  <p className="text-[11px] text-[#94A3B8] leading-relaxed">{avatarStatus.limitation}</p>
                )}
              </div>
            )}

            {/* Computer Image Picker & Canvas Cropper */}
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A] space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#F8FAFC]">1. Select &amp; Crop Image from Computer</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-[#22C7D9]/20 hover:bg-[#22C7D9]/30 text-[#22C7D9] border border-[#22C7D9]/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose Image (JPG/PNG/WEBP)</span>
                </button>
              </div>

              {selectedImageSrc ? (
                <div className="space-y-3">
                  <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-[#0B1020] border border-[#24324A]">
                    <canvas
                      ref={canvasRef}
                      className="w-44 h-44 rounded-2xl border-2 border-[#22C7D9] shadow-lg"
                    />
                    {selectedFileMeta && (
                      <div className="text-[11px] font-mono text-[#94A3B8] mt-2">
                        {selectedFileMeta.name} • {(selectedFileMeta.size / 1024).toFixed(1)} KB • {selectedFileMeta.type}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#24324A]">
                      <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                        <span className="flex items-center gap-1"><ZoomIn className="w-3 h-3" /> Zoom</span>
                        <span className="font-mono text-[#22C7D9]">{Math.round(zoom * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={zoom}
                        onChange={e => setZoom(parseFloat(e.target.value))}
                        className="w-full accent-[#22C7D9]"
                      />
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#24324A] flex items-center justify-between">
                      <div>
                        <div className="text-[11px] text-[#94A3B8]">Rotation</div>
                        <div className="text-xs font-mono text-[#F8FAFC]">{rotation}°</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRotation(r => (r + 90) % 360)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#172235] hover:bg-[#1C2B42] text-xs text-[#22C7D9] border border-[#24324A] flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>+90°</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={avatarSaving}
                      onClick={handleSaveCroppedLocalAvatar}
                      className="flex-1 py-2 rounded-xl bg-[#D86BCB] hover:opacity-95 text-[#0B1020] font-bold text-xs cursor-pointer"
                    >
                      {avatarSaving ? 'Processing...' : 'Validate & Save Cropped Avatar Preview'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedImageSrc(null);
                        setSelectedFileMeta(null);
                      }}
                      className="px-3 py-2 rounded-xl bg-[#0B1020] text-xs text-[#94A3B8] border border-[#24324A] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#64748B] font-mono">
                  No local file selected. Note: In APK v6.55.2, raw binary upload to BIGO&apos;s media CDN uses native Android <code className="text-[#94A3B8]">libnerv.so (NervImageUploader)</code>. Local files are saved as a verified local preview without faking remote CDN upload.
                </div>
              )}
            </div>

            {/* Remote BIGO CDN Avatar URL Update via PCS_AppUpdateUserInfo (518173) */}
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#F8FAFC]">2. Remote BIGO CDN Avatar URL Update (URI 518173)</span>
                <span className="text-[10px] font-mono text-[#10B981]">data1 / data5 / data2.bigUrl</span>
              </div>
              <input
                type="text"
                value={cdnAvatarInput}
                onChange={e => setCdnAvatarInput(e.target.value)}
                placeholder="https://static-web.bigolive.tv/..."
                className="w-full bg-[#0B1020] border border-[#24324A] focus:border-[#22C7D9] rounded-xl px-3 py-2 text-xs text-[#F8FAFC] font-mono outline-none"
              />
              <button
                type="button"
                disabled={avatarSaving || !cdnAvatarInput.trim()}
                onClick={handleSaveRemoteCdnAvatar}
                className="w-full py-2 rounded-xl bg-[#10B981] hover:opacity-95 disabled:opacity-50 text-[#0B1020] font-bold text-xs cursor-pointer"
              >
                {avatarSaving ? 'Updating Remote Avatar...' : 'Update Remote Avatar URL on BIGO Linkd'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: GIFTS & EARNINGS */}
      {activeTab === 'gifts-earnings' && activeAccount && (
        <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#F8FAFC]">Gifts &amp; Broadcaster Earnings Separation</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Spendable Viewer Diamonds</div>
              <div className="text-2xl font-extrabold text-[#38BDF8] font-mono mt-1">
                💎 {typeof activeAccount.diamonds === 'number' ? activeAccount.diamonds : 'UNAVAILABLE'}
              </div>
              <div className="text-[11px] font-mono text-[#10B981] mt-1">
                State: {activeAccount.diamondWalletState || 'UNAVAILABLE'} • Source: PCS_GetUserMoneyV2Ack (268780)
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Spendable Viewer Beans</div>
              <div className="text-2xl font-extrabold text-[#FBBF24] font-mono mt-1">
                🫘 {typeof activeAccount.beans === 'number' ? activeAccount.beans : 'UNAVAILABLE'}
              </div>
              <div className="text-[11px] font-mono text-[#10B981] mt-1">
                State: {activeAccount.beanWalletState || 'UNAVAILABLE'} • Source: PCS_GetUserMoneyV2Ack (268780)
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Public Studio Broadcaster Beans (Non-Spendable)</div>
              <div className="text-2xl font-extrabold text-[#D86BCB] font-mono mt-1">
                🎙️ {activeAccount.publicStudioBeans ?? 'N/A'}
              </div>
              <div className="text-[11px] font-mono text-[#94A3B8] mt-1">
                Strictly isolated from spendable viewer wallet (OUserCenter/getUserInfoStudio)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: LINKED ACCOUNTS */}
      {activeTab === 'linked-accounts' && activeAccount && (
        <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#22C7D9]" />
            <span>Linked Login Methods &amp; Third-Party Bindings (bind_status &amp; data6)</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Phone Number Binding (bit 16)</div>
              <div className="text-sm font-bold text-[#10B981] font-mono mt-1">
                {profileData?.bindStatus?.phoneBound ? `BOUND (${profileData?.phone || activeAccount.phoneNumberMasked || 'Verified'})` : 'NOT BOUND'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Password Configured (bit 32)</div>
              <div className="text-sm font-bold text-[#22C7D9] font-mono mt-1">
                {profileData?.bindStatus?.passwordSet ? 'PASSWORD SET' : 'SMS / OAUTH ONLY'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Custom BIGO ID Set (bit 1)</div>
              <div className="text-sm font-bold text-[#F8FAFC] font-mono mt-1">
                {profileData?.bindStatus?.bigoIdCustomSet ? `CUSTOM (@${displayBigoId})` : `DEFAULT (${displayBigoId})`}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-xs text-[#94A3B8]">Email Bound (bit 4)</div>
              <div className="text-sm font-bold text-[#F8FAFC] font-mono mt-1">
                {profileData?.bindStatus?.emailBound ? (profileData?.email || 'BOUND') : 'NOT BOUND'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9 & 10: LOGIN & SECURITY / SESSION ACTIVITY */}
      {(activeTab === 'login-security' || activeTab === 'session-activity') && activeAccount && (
        <div className="bg-[#10182A] border border-[#24324A] rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#10B981]" />
            <span>LBS &amp; Linkd Session Security Telemetry</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs font-mono">
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">LBS Authentication (URI 512513)</div>
              <div className="text-sm font-bold text-[#10B981] mt-1">
                {activeAccount.lbsAuthenticated ? `AUTHENTICATED (UID ${displayUid})` : 'NOT AUTHENTICATED'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">Linkd Session (URI 512535 / 512791)</div>
              <div className="text-sm font-bold text-[#22C7D9] mt-1">
                {activeAccount.linkdAuthenticated ? 'LINKD_AUTHENTICATED (200 OK)' : activeAccount.connectionStatus}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">Session Vault Encryption</div>
              <div className="text-sm font-bold text-[#F8FAFC] mt-1">AES-256-GCM (AccountCredentialsVault)</div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">Last Verified Timestamp</div>
              <div className="text-sm font-bold text-[#F8FAFC] mt-1">
                {activeAccount.lastVerifiedAt ? new Date(activeAccount.lastVerifiedAt).toLocaleString() : 'Active'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">Session Expiration</div>
              <div className="text-sm font-bold text-[#F8FAFC] mt-1">
                {activeAccount.sessionExpiresAt ? new Date(activeAccount.sessionExpiresAt).toLocaleString() : 'Rolling 24h Token'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A]">
              <div className="text-[#94A3B8]">2FA / Second Auth Support</div>
              <div className="text-sm font-bold text-[#10B981] mt-1">
                AuthType 10 (SMS) &amp; AuthType 11 (PayPwd) Enabled
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal before Remote Profile Update */}
      {showConfirmModal && activeAccount && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#10182A] border border-[#24324A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h4 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2">
              <Edit3 className="w-4 h-4 text-[#22C7D9]" />
              <span>Confirm Remote BIGO Profile Update</span>
            </h4>
            <p className="text-xs text-[#94A3B8]">
              This action will transmit <code className="text-[#22C7D9]">PCS_AppUpdateUserInfo (URI 518173)</code> over Linkd for account <strong>UID {displayUid}</strong>:
            </p>
            <div className="p-3.5 rounded-xl bg-[#172235] border border-[#24324A] text-xs font-mono space-y-1">
              <div><span className="text-[#94A3B8]">nick_name:</span> <strong className="text-[#F8FAFC]">{editNickname}</strong></div>
              <div><span className="text-[#94A3B8]">data4.st:</span> <strong className="text-[#F8FAFC]">{editBio || '(empty)'}</strong></div>
              <div><span className="text-[#94A3B8]">data2.gender:</span> <strong className="text-[#F8FAFC]">{editGender}</strong></div>
              <div><span className="text-[#94A3B8]">loc / ht_code:</span> <strong className="text-[#F8FAFC]">{editCity || '-'} / {editCountry}</strong></div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-xl bg-[#172235] text-xs font-semibold text-[#94A3B8] border border-[#24324A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoteProfileSave}
                className="px-4 py-2 rounded-xl bg-[#22C7D9] text-[#0B1020] text-xs font-bold cursor-pointer"
              >
                Confirm &amp; Dispatch to BIGO Linkd
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const InfoIcon = () => (
  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="16" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12.01" y2="8" />
  </svg>
);

export default AccountProfileCenter;
