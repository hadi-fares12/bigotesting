import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Phone,
  Shield,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  RefreshCw,
  Globe,
  KeyRound,
  LogOut,
  Trash2,
  Coins,
  UserCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Smartphone,
  QrCode,
  Users,
  UserPlus,
  Activity,
  Sparkles,
  Check,
  Tv2,
  Edit3,
  Wallet,
  ArrowRightLeft,
  Terminal,
  LogIn,
  Send,
  Search,
  X,
  Wifi,
  Zap,
  RotateCcw,
  Battery,
  Gem,
  Lock,
  MessageCircle,
  Mail,
  Fingerprint,
  Clipboard
} from 'lucide-react';

export type ProviderAuthStatus =
  | 'AVAILABLE'
  | 'AUTHORIZING'
  | 'USER_APPROVAL_REQUIRED'
  | 'PROVIDER_AUTHENTICATED'
  | 'APPLICATION_AUTH_PENDING'
  | 'SESSION_VERIFIED'
  | 'VERIFIED_LIMITED_CAPABILITIES'
  | 'AUTH_REQUIRED'
  | 'CONFIG_REQUIRED'
  | 'FAILED'
  | 'DISABLED'
  | 'BIGO_AUTHENTICATED'
  | 'LINKD_AUTHENTICATED'
  | 'WEB_AUTHENTICATED'
  | 'UPSTREAM_VERIFIED'
  | 'UNSUPPORTED'
  | 'EXPIRED';

export type AccountsSubView =
  | 'all-accounts'
  | 'add-account'
  | 'social-login'
  | 'qr-login'
  | 'session-health'
  | 'account-switching';

interface CountryInfo {
  iso2: string;
  name: string;
  dialCode: string;
  regionGroup: string;
  flag: string;
}

export interface AuthLoginSectionProps {
  liveAccounts: any[];
  storedAccounts?: Array<{id: string; displayName?: string; nickname?: string}>;
  validAccounts: any[];
  balances?: any[];
  accountExpiryMap?: Record<string, any>;
  removingAccountId: string | null;
  refreshingWalletId: string | null;
  countryCode: string;
  setCountryCode: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  expectedId: string;
  setExpectedId: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  authLoading: boolean;
  authError: string | null;
  authSuccess: string | null;
  handleLoginSubmit: (e: React.FormEvent) => void;
  handleRefreshWallet: (accountId: string) => void;
  fetchAccountExpiry?: (accountId: string) => void;
  handleRemoveAccount: (accountId: string) => void;
  onRefreshAccounts: () => void;
  getAccountBeans: (acc: any) => any;
  getAccountDiamonds: (acc: any) => any;
  formatBeansDisplay: (v: any) => string;
  formatDiamondsDisplay: (v: any) => string;
  selectedAccountId?: string;
  onSelectAccount?: (accountId: string) => void;
  initialSubView?: AccountsSubView;
  onNavigateAction?: (action: 'view-profile' | 'edit-profile' | 'open-rooms' | 'open-wallet', accountId: string) => void;
}

interface SocialProviderDef {
  id: string;
  name: string;
  arabicName: string;
  region: string;
  wireType: number;
  wirePrefix: string;
  iconBg: string;
  textColor: string;
  iconText: string;
  description: string;
}

// Complete list of ALL 14 BIGO APK official third-party providers worldwide
const ALL_GLOBAL_PROVIDERS: SocialProviderDef[] = [
  {
    id: 'google',
    name: 'Google',
    arabicName: 'جوجل',
    region: 'عالمي / Global',
    wireType: 145,
    wirePrefix: 'gg_',
    iconBg: 'bg-white text-rose-600',
    textColor: 'text-rose-500',
    iconText: 'G',
    description: 'تسجيل الدخول عبر حساب Google / Gmail المسجل في BIGO LIVE'
  },
  {
    id: 'facebook',
    name: 'Facebook',
    arabicName: 'فيسبوك',
    region: 'عالمي / Global',
    wireType: 1,
    wirePrefix: 'fb_',
    iconBg: 'bg-[#1877F2] text-white',
    textColor: 'text-blue-400',
    iconText: 'f',
    description: 'تسجيل الدخول عبر حساب فيسبوك المرتبط بحساب BIGO'
  },
  {
    id: 'apple',
    name: 'Apple ID',
    arabicName: 'آبل',
    region: 'iOS / آيفون عالمياً',
    wireType: 70,
    wirePrefix: 'ap_',
    iconBg: 'bg-white text-black',
    textColor: 'text-ink',
    iconText: '',
    description: 'تسجيل الدخول عبر معرّف Apple ID لأجهزة iPhone وiPad'
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    arabicName: 'واتساب',
    region: 'الشرق الأوسط / عالمي',
    wireType: 4,
    wirePrefix: 'wa_',
    iconBg: 'bg-[#25D366] text-white',
    textColor: 'text-emerald-400',
    iconText: 'WA',
    description: 'تسجيل الدخول واستلام كود التحقق السريع عبر تطبيق WhatsApp'
  },
  {
    id: 'telegram',
    name: 'Telegram',
    arabicName: 'تيليجرام',
    region: 'الشرق الأوسط / العراق / روسيا',
    wireType: 105,
    wirePrefix: 'tg_',
    iconBg: 'bg-[#26A5E4] text-white',
    textColor: 'text-cyan-400',
    iconText: 'TG',
    description: 'تسجيل الدخول المباشر عبر حساب تيليجرام وتأكيد الإشعار'
  },
  {
    id: 'snapchat',
    name: 'Snapchat',
    arabicName: 'سناب شات',
    region: 'الخليج العربي / أمريكا',
    wireType: 72,
    wirePrefix: 'sc_',
    iconBg: 'bg-[#FFFC00] text-black',
    textColor: 'text-yellow-400',
    iconText: '👻',
    description: 'تسجيل الدخول عبر حساب سناب شات (شائع في السعودية والخليج)'
  },
  {
    id: 'twitter',
    name: 'Twitter (X)',
    arabicName: 'تويتر / إكس',
    region: 'الخليج العربي / أمريكا / اليابان',
    wireType: 2,
    wirePrefix: 'tw_',
    iconBg: 'bg-black text-white border border-slate-700',
    textColor: 'text-slate-200',
    iconText: '𝕏',
    description: 'تسجيل الدخول عبر منصة X / Twitter'
  },
  {
    id: 'vk',
    name: 'VKontakte',
    arabicName: 'فكونتاكتي (VK)',
    region: 'روسيا / CIS',
    wireType: 16,
    wirePrefix: 'vk_',
    iconBg: 'bg-[#4C75A3] text-white',
    textColor: 'text-indigo-400',
    iconText: 'VK',
    description: 'تسجيل الدخول عبر شبكة VK الروسية'
  },
  {
    id: 'line',
    name: 'LINE',
    arabicName: 'لاين',
    region: 'اليابان / تايلاند / تايوان',
    wireType: 67,
    wirePrefix: 'ln_',
    iconBg: 'bg-[#06C755] text-white',
    textColor: 'text-emerald-400',
    iconText: 'LINE',
    description: 'تسجيل الدخول عبر تطبيق LINE الشهير في شرق آسيا'
  },
  {
    id: 'kakaotalk',
    name: 'KakaoTalk',
    arabicName: 'كاكاو توك',
    region: 'كوريا الجنوبية',
    wireType: 68,
    wirePrefix: 'kk_',
    iconBg: 'bg-[#FEE500] text-black',
    textColor: 'text-amber-400',
    iconText: 'TALK',
    description: 'تسجيل الدخول عبر تطبيق Kakao الكوري الجنوبي'
  },
  {
    id: 'yandex',
    name: 'Yandex',
    arabicName: 'ياندكس',
    region: 'روسيا وأوروبا الشرقية',
    wireType: 71,
    wirePrefix: 'yd_',
    iconBg: 'bg-[#FC3F1D] text-white',
    textColor: 'text-red-400',
    iconText: 'Y',
    description: 'تسجيل الدخول عبر حساب Yandex الروسي'
  },
  {
    id: 'huawei',
    name: 'Huawei ID',
    arabicName: 'هواوي',
    region: 'أجهزة Huawei عالمياً',
    wireType: 65,
    wirePrefix: 'hw_',
    iconBg: 'bg-[#CE0E2D] text-white',
    textColor: 'text-rose-400',
    iconText: 'HW',
    description: 'تسجيل الدخول عبر معرّف Huawei ID لمستخدمي هواتف هواوي'
  },
  {
    id: 'wechat',
    name: 'WeChat',
    arabicName: 'وي شات',
    region: 'الصين وآسيا',
    wireType: 10,
    wirePrefix: 'wx_',
    iconBg: 'bg-[#07C160] text-white',
    textColor: 'text-emerald-400',
    iconText: 'WX',
    description: 'تسجيل الدخول عبر منصة WeChat الصينية'
  },
  {
    id: 'qq',
    name: 'QQ',
    arabicName: 'كيو كيو',
    region: 'الصين وآسيا',
    wireType: 11,
    wirePrefix: 'qq_',
    iconBg: 'bg-[#12B7F5] text-white',
    textColor: 'text-sky-400',
    iconText: 'QQ',
    description: 'تسجيل الدخول عبر شبكة QQ'
  }
];

export const AuthLoginSection: React.FC<AuthLoginSectionProps> = ({
  liveAccounts,
  storedAccounts = [],
  validAccounts,
  removingAccountId,
  refreshingWalletId,
  countryCode,
  setCountryCode,
  phone,
  setPhone,
  password,
  setPassword,
  expectedId,
  setExpectedId,
  showPassword,
  setShowPassword,
  authLoading,
  authError,
  authSuccess,
  handleLoginSubmit,
  handleRefreshWallet,
  handleRemoveAccount,
  onRefreshAccounts,
  getAccountBeans,
  getAccountDiamonds,
  formatBeansDisplay,
  formatDiamondsDisplay,
  selectedAccountId,
  onSelectAccount,
  initialSubView = 'all-accounts',
  onNavigateAction
}) => {
  const [storedPage, setStoredPage] = useState(0);
  const pageSize = 25;
  const maxStoredPage = Math.max(0, Math.ceil(storedAccounts.length / pageSize) - 1);
  const currentStoredPage = Math.min(storedPage, maxStoredPage);
  const [subView, setSubView] = useState<AccountsSubView>(initialSubView);
  const [loginMethodTab, setLoginMethodTab] = useState<'phone' | 'otp' | 'signup' | 'qr' | 'social' | 'vault' | 'update_pwd'>(
    initialSubView === 'social-login' ? 'social'
    : initialSubView === 'qr-login' ? 'qr'
    : initialSubView === 'add-account' ? 'phone'
    : (validAccounts.length > 0 ? 'vault' : 'phone')
  );
  const [phoneInputType, setPhoneInputType] = useState<'phone' | 'email_id'>('phone');
  const [otpDeliveryChannel, setOtpDeliveryChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [otpPurpose, setOtpPurpose] = useState<'login' | 'forgot_password'>('login');

  // Direct Password Update state (V120)
  const [directPwdAccountId, setDirectPwdAccountId] = useState<string>('');
  const [directPwdNew, setDirectPwdNew] = useState<string>('');
  const [directWalletPin, setDirectWalletPin] = useState<string>('');
  const [showDirectPwd, setShowDirectPwd] = useState<boolean>(false);
  const [directPwdLoading, setDirectPwdLoading] = useState<boolean>(false);
  const [directPwdFeedback, setDirectPwdFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [activeProviderId, setActiveProviderId] = useState<string>('google');
  const [socialSearchQuery, setSocialSearchQuery] = useState<string>('');
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState<boolean>(false);
  const [emailOrId, setEmailOrId] = useState<string>('');

  // Country Picker Modal state
  const [isCountryModalOpen, setIsCountryModalOpen] = useState<boolean>(false);
  const [countrySearchQuery, setCountrySearchQuery] = useState<string>('');
  const [countries, setCountries] = useState<CountryInfo[]>([]);
  const [selectedIso, setSelectedIso] = useState<string>('LB');

  // SMS / WhatsApp Verification state
  const [smsCode, setSmsCode] = useState<string>('');
  const [securityUid, setSecurityUid] = useState<string>('');
  const [secondAuthMode, setSecondAuthMode] = useState<'sms' | 'pay_pwd'>('sms');
  const [inline2faPin, setInline2faPin] = useState<string>('');
  const [inline2faLoading, setInline2faLoading] = useState<boolean>(false);
  const [inline2faError, setInline2faError] = useState<string | null>(null);
  const [inline2faSuccess, setInline2faSuccess] = useState<string | null>(null);
  const [smsRequestLoading, setSmsRequestLoading] = useState<boolean>(false);
  const [smsLoginLoading, setSmsLoginLoading] = useState<boolean>(false);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [smsFeedback, setSmsFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Auto-detect 421 Second Authentication Required and extract Security UID
  useEffect(() => {
    if (authError && (authError.includes('421') || authError.includes('Second Authentication'))) {
      const m = authError.match(/(?:UID|Security UID)\s+(\d{5,15})/i);
      if (m && m[1]) {
        setSecurityUid(m[1]);
        setOtpPurpose('login');
        setInline2faError(null);
        setInline2faSuccess(null);
      }
    }
  }, [authError]);

  const handleInline2faVerify = async () => {
    const uidMatch = authError?.match(/(?:UID|Security UID)\s+(\d{5,15})/i);
    const resolvedUid = securityUid.trim() || (uidMatch ? uidMatch[1] : '');
    if (!resolvedUid || inline2faPin.trim().length !== 6 || inline2faLoading) return;
    setInline2faLoading(true);
    setInline2faError(null);
    setInline2faSuccess(null);
    try {
      const res = await fetch('/api/accounts/sms-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: countryCode.trim(),
          phoneNumber: phone.trim(),
          pinCode: inline2faPin.trim(),
          payPassword: inline2faPin.trim(),
          businessType: 8,
          securityUid: resolvedUid,
          authType: 11
        })
      });
      const data = await res.json();
      if (data?.success) {
        setInline2faSuccess('تم التحقق بنجاح وتسجيل الدخول في BIGO LBS!');
        setInline2faPin('');
        onRefreshAccounts();
        const newAccId = data?.account?.id || data?.account?.localAccountId || data?.accountId;
        if (newAccId && onSelectAccount) {
          onSelectAccount(newAccId);
        }
        setLoginMethodTab('vault');
      } else {
        setInline2faError(data?.message || 'كود المحفظة / كلمة سر الأمان غير صحيحة.');
      }
    } catch (err: any) {
      setInline2faError(err?.message || 'فشل التحقق الثنائي.');
    } finally {
      setInline2faLoading(false);
    }
  };

  // Official QR Login state
  const [qrChallenge, setQrChallenge] = useState<any | null>(null);
  const [qrLoading, setQrLoading] = useState<boolean>(false);
  const [qrCountdownSec, setQrCountdownSec] = useState<number>(600);

  // New Account Signup (PAppUserRegister URI 770817) state
  const [signupPhone, setSignupPhone] = useState<string>('');
  const [signupPin, setSignupPin] = useState<string>('');
  const [signupPassword, setSignupPassword] = useState<string>('');
  const [signupWalletCode, setSignupWalletCode] = useState<string>('');
  const [showSignupPassword, setShowSignupPassword] = useState<boolean>(false);
  const [signupNickname, setSignupNickname] = useState<string>('');
  const [signupGender, setSignupGender] = useState<'1' | '2'>('1');
  const [signupSmsCountdown, setSignupSmsCountdown] = useState<number>(0);
  const [signupSmsLoading, setSignupSmsLoading] = useState<boolean>(false);
  const [signupSubmitting, setSignupSubmitting] = useState<boolean>(false);
  const [signupFeedback, setSignupFeedback] = useState<{ type: 'idle' | 'success' | 'error'; message: string }>({ type: 'idle', message: '' });
  const [qrSuccessBanner, setQrSuccessBanner] = useState<string | null>(null);

  // Social Direct Token Login (PCS_LoginLbs URI 512257 in Java) state
  const [socialTokenInput, setSocialTokenInput] = useState<string>('');
  const [oauthLoading, setOauthLoading] = useState<boolean>(false);
  const oauthPollTimerRef = useRef<any>(null);
  const [directTokenLoading, setDirectTokenLoading] = useState<boolean>(false);
  const [detectingSessionLoading, setDetectingSessionLoading] = useState<boolean>(false);
  const socialLoginLoading = oauthLoading || directTokenLoading || detectingSessionLoading;
  const [socialLoginFeedback, setSocialLoginFeedback] = useState<{ type: 'success' | 'error' | 'idle'; message: string } | null>(null);

  // Account feedback toast
  const [accountToast, setAccountToast] = useState<string | null>(null);
  const [verifyingSessionId, setVerifyingSessionId] = useState<string | null>(null);

  // Sync initial subView
  useEffect(() => {
    setSubView(initialSubView);
    if (initialSubView === 'social-login') setLoginMethodTab('social');
    else if (initialSubView === 'qr-login') setLoginMethodTab('qr');
    else if (initialSubView === 'add-account') setLoginMethodTab('phone');
    else if (initialSubView === 'all-accounts' || initialSubView === 'account-switching' || initialSubView === 'session-health') {
      setLoginMethodTab('vault');
    }
  }, [initialSubView]);

  // Load countries on mount
  useEffect(() => {
    fetch(`/api/accounts/providers?country=${encodeURIComponent(selectedIso)}&device=android`)
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data?.countries)) setCountries(data.countries);
        if (data?.selectedCountry?.dialCode) setCountryCode(data.selectedCountry.dialCode);
      })
      .catch(() => {});
  }, []);

  // Filtered countries for modal
  const filteredCountries = useMemo(() => {
    const q = countrySearchQuery.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.dialCode.includes(q) ||
      c.iso2.toLowerCase().includes(q)
    );
  }, [countries, countrySearchQuery]);

  // Popular countries pinned at top
  const popularIsos = ['LB', 'IQ', 'SA', 'AE', 'EG', 'JO', 'KW', 'US', 'TR', 'DE', 'GB'];
  const popularCountries = useMemo(() => {
    return popularIsos.map(iso => countries.find(c => c.iso2 === iso)).filter(Boolean) as CountryInfo[];
  }, [countries]);

  // Filtered social providers
  const filteredSocialProviders = useMemo(() => {
    const q = socialSearchQuery.trim().toLowerCase();
    if (!q) return ALL_GLOBAL_PROVIDERS;
    return ALL_GLOBAL_PROVIDERS.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.arabicName.includes(q) ||
      p.region.toLowerCase().includes(q)
    );
  }, [socialSearchQuery]);

  // Selected social provider details
  const currentProvider = ALL_GLOBAL_PROVIDERS.find(p => p.id === activeProviderId) || ALL_GLOBAL_PROVIDERS[0];

  // QR Generation & Polling
  const generateOfficialQr = async () => {
    setQrLoading(true);
    setQrSuccessBanner(null);
    try {
      const res = await fetch('/api/auth/qr/generate', { method: 'POST' });
      const data = await res.json();
      const challengeObj = data?.challenge || (data?.success && data?.qrDataUrl ? data : null);
      if (challengeObj) {
        setQrChallenge(challengeObj);
        const expiresAt = challengeObj.expiresAt || 0;
        const now = Date.now();
        const durationSec = expiresAt > now ? Math.round((expiresAt - now) / 1000) : 120;
        setQrCountdownSec(durationSec);
      }
    } catch (err) {
      console.error('Failed to generate official QR:', err);
    } finally {
      setQrLoading(false);
    }
  };

  // Cleanup any OAuth poll timer on unmount
  useEffect(() => {
    return () => {
      if (oauthPollTimerRef.current) {
        clearInterval(oauthPollTimerRef.current);
        oauthPollTimerRef.current = null;
      }
    };
  }, []);

  const switchLoginTab = (tab: 'phone' | 'otp' | 'signup' | 'qr' | 'social' | 'vault' | 'update_pwd') => {
    setLoginMethodTab(tab);
    if (tab === 'otp') {
      if (phone.includes('@')) {
        setPhone('');
      } else if (/[^0-9]/.test(phone)) {
        setPhone(phone.replace(/[^0-9]/g, ''));
      }
    }
    if (tab === 'update_pwd') {
      setDirectPwdFeedback(null);
    }
    if (tab === 'qr') {
      if (!qrChallenge || qrCountdownSec <= 5) {
        generateOfficialQr();
      }
    }
  };

  const handleSelectGoogleAccount = async (accId: string) => {
    setIsGoogleModalOpen(false);
    try {
      await fetch('/api/accounts/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: accId })
      });
    } catch {}
    if (onSelectAccount) onSelectAccount(accId);
    setAccountToast(`تم اختيار الحساب الموثق عبر الهاتف (Linkd TCP): ${accId}`);
    setLoginMethodTab('vault');
    onRefreshAccounts();
  };

  useEffect(() => {
    if (loginMethodTab === 'qr' && !qrChallenge && !qrLoading) {
      generateOfficialQr();
    }
  }, [loginMethodTab]);

  useEffect(() => {
    if (loginMethodTab !== 'qr' || !qrChallenge) return;
    const t = setInterval(() => {
      setQrCountdownSec(prev => {
        if (prev <= 1) {
          clearInterval(t);
          generateOfficialQr();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [loginMethodTab, qrChallenge?.challengeId]);

  useEffect(() => {
    if (
      loginMethodTab !== 'qr' ||
      !qrChallenge?.challengeId ||
      qrChallenge.status === 'CONFIRMED' ||
      qrChallenge.status === 'EXPIRED'
    ) {
      return;
    }
    let cancelled = false;
    let pollInFlight = false;
    let activeController: AbortController | null = null;
    const challengeId = qrChallenge.challengeId;
    const currentStatus = qrChallenge.status;

    const interval = setInterval(async () => {
      if (cancelled || pollInFlight || document.hidden) return;
      pollInFlight = true;
      activeController = new AbortController();
      try {
        const res = await fetch(`/api/auth/qr/poll/${encodeURIComponent(challengeId)}`, {
          signal: activeController.signal
        });
        if (cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        if (data?.success) {
          if (data.status !== currentStatus) {
            setQrChallenge((prev: any) => ({
              ...prev,
              status: data.status,
              authenticatedAccount: data.authenticatedAccount || prev?.authenticatedAccount
            }));
          }
          if (data.status === 'CONFIRMED') {
            const acc = data.authenticatedAccount;
            setQrSuccessBanner(
              `Official BIGO QR Login Confirmed: ${acc?.displayName || 'Account'} (UID: ${acc?.bigoId || 'Verified'}) — Mobile Session Established!`
            );
            onRefreshAccounts();
            if (acc?.id && onSelectAccount) onSelectAccount(acc.id);
          }
        }
      } catch {} finally {
        pollInFlight = false;
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(interval);
      if (activeController) activeController.abort();
    };
  }, [loginMethodTab, qrChallenge?.challengeId, qrChallenge?.status]);

    // Signup SMS Countdown timer
  useEffect(() => {
    if (signupSmsCountdown <= 0) return;
    const timer = setTimeout(() => setSignupSmsCountdown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [signupSmsCountdown]);

  const handleSignupRequestSms = async () => {
    const currentCc = countries.find(c => c.iso2 === selectedIso)?.dialCode.replace('+', '') || '961';
    const cleanPhone = signupPhone.trim().replace(/^0+/, '');
    if (!cleanPhone || cleanPhone.length < 5) {
      setSignupFeedback({ type: 'error', message: 'يرجى إدخال رقم هاتف صالح أولاً' });
      return;
    }
    setSignupSmsLoading(true);
    setSignupFeedback({ type: 'idle', message: '' });
    try {
      const res = await fetch('/api/accounts/signup-request-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ countryCode: currentCc, phoneNumber: cleanPhone })
      });
      const data = await res.json();
      // FIX: Trust only the 'success' boolean from Java engine — do NOT infer success from resCode alone.
      // resCode 525 = VERIFICATION_ABNORMAL (not sent), must NOT show as success.
      if (data.success === true) {
        setSignupFeedback({ type: 'success', message: data.message || 'تم إرسال كود التحقق (SMS OTP) بنجاح عبر خوادم BIGO' });
        setSignupSmsCountdown(60);
      } else {
        const errMsg = data.message || `فشل إرسال الكود (رمز الخطأ ${data.resCode ?? data.state ?? 'غير معروف'})`;
        setSignupFeedback({ type: 'error', message: errMsg });
      }
    } catch (err: any) {
      setSignupFeedback({ type: 'error', message: `خطأ في الاتصال: ${err.message}` });
    } finally {
      setSignupSmsLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const currentCc = countries.find(c => c.iso2 === selectedIso)?.dialCode.replace('+', '') || '961';
    const cleanPhone = signupPhone.trim().replace(/^0+/, '');
    if (!cleanPhone || cleanPhone.length < 5) {
      setSignupFeedback({ type: 'error', message: 'يرجى إدخال رقم هاتف صالح' });
      return;
    }
    if (!signupPin || signupPin.length < 4) {
      setSignupFeedback({ type: 'error', message: 'يرجى إدخال كود التحقق المرسل إلى هاتفك' });
      return;
    }
    if (!signupPassword || signupPassword.length < 6) {
      setSignupFeedback({ type: 'error', message: 'كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل' });
      return;
    }
    setSignupSubmitting(true);
    setSignupFeedback({ type: 'idle', message: '' });
    try {
      const res = await fetch('/api/accounts/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: currentCc,
          phoneNumber: cleanPhone,
          pinCode: signupPin.trim(),
          password: signupPassword,
          walletCode: /^\d{6}$/.test(signupWalletCode.trim()) ? signupWalletCode.trim() : undefined,
          nickname: signupNickname.trim() || undefined,
          gender: parseInt(signupGender, 10)
        })
      });
      const data = await res.json();
      if (data.success && data.account) {
        setSignupFeedback({
          type: 'success',
          message: `تم إنشاء وتوثيق الحساب الجديد بنجاح في BIGO! المعرف المعتمد: ${data.account.serverVerifiedBigoId || data.account.id || ''}`
        });
        setAccountToast(`تم تسجيل وتوثيق الحساب الجديد بنجاح: ${data.account.serverVerifiedBigoId || data.account.id}`);
        onRefreshAccounts();
        setTimeout(() => {
          setLoginMethodTab('vault');
        }, 1500);
      } else {
        setSignupFeedback({
          type: 'error',
          message: data.message || `فشل إنشاء الحساب (رمز الخادم: ${data.resCode || data.state || 'REJECTED'})`
        });
      }
    } catch (err: any) {
      setSignupFeedback({ type: 'error', message: `خطأ أثناء إنشاء الحساب: ${err.message}` });
    } finally {
      setSignupSubmitting(false);
    }
  };

  // SMS 60s cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown(prev => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  const handleRequestOtp = async (purposeOverride?: 'login' | 'forgot_password') => {
    if (!phone.trim() || resendCooldown > 0 || smsRequestLoading) return;
    setSmsRequestLoading(true);
    setSmsFeedback(null);
    const effPurpose = purposeOverride || otpPurpose;
    const is2FA = securityUid.trim().length >= 5 && effPurpose === 'login';
    const endpoint = effPurpose === 'forgot_password' ? '/api/accounts/forgot-password' : '/api/accounts/sms-request';
    const bizType = effPurpose === 'forgot_password' ? 9 : (is2FA ? 8 : (otpDeliveryChannel === 'whatsapp' ? 4 : 7));
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: countryCode.trim(),
          phoneNumber: phone.trim(),
          businessType: bizType,
          ...(is2FA ? { securityUid: securityUid.trim() } : {})
        })
      });
      const data = await res.json();
      // FIX: resCode 522 means BIGO's cooldown is active and this request did NOT send a new SMS
      // (an earlier SMS may already be in flight, but this response is not proof of that either).
      // Treating it as success falsely told the owner a fresh OTP had just been sent. Only a genuine
      // `success === true` (provider accepted THIS request and initiated a new SMS) counts as success.
      if (data?.success === true) {
        setResendCooldown(60);
        setSmsFeedback({
          type: 'success',
          message: otpDeliveryChannel === 'whatsapp'
            ? 'تم إرسال كود التحقق بنجاح إلى تطبيق WhatsApp على هاتفك!'
            : 'تم إرسال كود التحقق بنجاح عبر رسالة SMS قصيرة!'
        });
      } else if (data?.resCode === 522) {
        // Cooldown active on BIGO's side: no new SMS was sent by this request. Keep the resend button
        // disabled for the cooldown window, but do NOT claim a fresh OTP was dispatched.
        setResendCooldown(60);
        setSmsFeedback({
          type: 'error',
          message: data?.message || 'لا يمكن إرسال كود جديد الآن (فترة الانتظار نشطة). قد يكون كود سابق قد أُرسل بالفعل — تحقق من هاتفك.'
        });
      } else {
        setSmsFeedback({ type: 'error', message: data?.message || 'تعذر إرسال كود التحقق، يرجى المحاولة لاحقاً.' });
      }
    } catch (e: any) {
      setSmsFeedback({ type: 'error', message: e.message || 'فشل إرسال كود التحقق.' });
    } finally {
      setSmsRequestLoading(false);
    }
  };

  const handleDirectPasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directPwdNew.trim() || directPwdNew.trim().length < 6) {
      setDirectPwdFeedback({ type: 'error', message: 'كلمة المرور الجديدة يجب أن تتكون من 6 خانات على الأقل.' });
      return;
    }
    setDirectPwdLoading(true);
    setDirectPwdFeedback(null);
    try {
      const payload: any = {
        newPassword: directPwdNew.trim(),
        countryCode: countryCode.trim(),
        phoneNumber: phone.trim(),
        ...( /^\d{6}$/.test(directWalletPin.trim()) ? { walletCode: directWalletPin.trim() } : {} )
      };
      if (directPwdAccountId) {
        payload.accountId = directPwdAccountId;
      } else if (!phone.trim()) {
        setDirectPwdFeedback({ type: 'error', message: 'يرجى اختيار حساب من القائمة أو إدخال رقم الهاتف.' });
        setDirectPwdLoading(false);
        return;
      }

      const res = await fetch('/api/accounts/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      // Release 7: success only for a provider-confirmed change (PUpdatePasswordRes 52253, resCode 200). Even then the
      // new password has not been verified by a login yet.
      if (data?.providerAccepted === true && data?.resCode === 200 && data?.passwordChangeState === 'PROVIDER_CHANGE_CONFIRMED') {
        setDirectPwdFeedback({
          type: 'success',
          message: 'BIGO accepted the password change (PUpdatePasswordRes 52253, resCode 200). Verification by login is still pending.'
        });
        setDirectPwdNew('');
        onRefreshAccounts();
      } else {
        setDirectPwdFeedback({
          type: 'error',
          message: data?.message || 'تعذر تحديث كلمة المرور عبر خوادم BIGO.'
        });
      }
    } catch (err: any) {
      setDirectPwdFeedback({ type: 'error', message: err.message || 'فشل الاتصال بالخادم.' });
    } finally {
      setDirectPwdLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !smsCode.trim() || smsLoginLoading) return;
    setSmsLoginLoading(true);
    setSmsFeedback(null);
    const is2FA = securityUid.trim().length >= 5;
    try {
      const res = await fetch('/api/accounts/sms-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: countryCode.trim(),
          phoneNumber: phone.trim(),
          pinCode: smsCode.trim(),
          businessType: is2FA ? 8 : (otpDeliveryChannel === 'whatsapp' ? 4 : 7),
          ...(is2FA ? {
            securityUid: securityUid.trim(),
            authType: secondAuthMode === 'pay_pwd' ? 11 : 10,
            ...(secondAuthMode === 'pay_pwd' ? { payPassword: smsCode.trim(), securityPassword: smsCode.trim() } : {})
          } : {})
        })
      });
      const data = await res.json();
      if (data?.success) {
        setSmsFeedback({ type: 'success', message: 'تم التحقق بنجاح وتوثيق جلسة الجوال في BIGO LBS!' });
        setSmsCode('');
        onRefreshAccounts();
        const newAccId = data?.account?.id || data?.account?.localAccountId || data?.accountId;
        if (newAccId && onSelectAccount) {
          onSelectAccount(newAccId);
        }
        setLoginMethodTab('vault');
      } else {
        setSmsFeedback({ type: 'error', message: data?.message || 'كود التحقق غير صحيح أو منتهي الصلاحية.' });
      }
    } catch (e: any) {
      setSmsFeedback({ type: 'error', message: e.message || 'فشل التحقق من الكود.' });
    } finally {
      setSmsLoginLoading(false);
    }
  };

  const handleSwitchActiveAccount = async (accountId: string) => {
    try {
      const res = await fetch('/api/accounts/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      const data = await res.json();
      // FIX: the backend forwards the Java service's raw result, which can be an error body
      // (e.g. { error: 'ACCOUNT_SWITCH_FAILED', message }) with HTTP 503, or { success: false, message }.
      // Only treat this as a successful switch when the response is actually ok and did not report failure.
      if (res.ok && data?.success !== false && !data?.error) {
        if (onSelectAccount) onSelectAccount(accountId);
        setAccountToast(data?.message || `تم التبديل للحساب: ${accountId}`);
        onRefreshAccounts();
      } else {
        setAccountToast(data?.message || 'فشل التبديل إلى الحساب المحدد. يرجى المحاولة مجدداً.');
      }
    } catch (err: any) {
      setAccountToast(err?.message || 'خطأ في الاتصال أثناء التبديل بين الحسابات.');
    }
  };

  const handleSignOutAccount = async (accountId: string) => {
    try {
      await fetch('/api/accounts/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      setAccountToast(`تم تسجيل الخروج من ${accountId}`);
      onRefreshAccounts();
    } catch {
      handleRemoveAccount(accountId);
    }
  };

  const handlePasteAndVerify = async () => {
    try {
      const textFromClip = await navigator.clipboard.readText();
      if (textFromClip && textFromClip.trim()) {
        const val = textFromClip.trim();
        setSocialTokenInput(val);
        setDirectTokenLoading(true);
        setSocialLoginFeedback(null);
        try {
          if (val.includes('=') || val.includes(';')) {
            const detectRes = await fetch('/api/auth/social/auto-detect', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ cookies: val, provider: currentProvider.id })
            });
            const detectData = await detectRes.json();
            if (detectData?.success && detectData.account) {
              setSocialLoginFeedback({
                type: 'success',
                message: `تم توثيق وتأكيد جلسة ${currentProvider.name} بنجاح! UID: ${detectData.account.bigoId || detectData.account.uid} (${detectData.account.displayName || ''})`
              });
              setAccountToast(`تم تسجيل الدخول بنجاح عبر ${currentProvider.name}`);
              onRefreshAccounts();
              if (detectData.account.id && onSelectAccount) {
                onSelectAccount(detectData.account.id);
              }
              return;
            } else {
              setSocialLoginFeedback({
                type: 'error',
                message: detectData?.message || 'الكوكيز المنسوخة غير صالحة أو منتهية الصلاحية لدى خوادم BIGO.'
              });
              return;
            }
          }
          // Fallback to direct token
          const res = await fetch('/api/accounts/social-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ providerId: currentProvider.id, token: val })
          });
          const data = await res.json();
          if (data?.success) {
            setSocialLoginFeedback({
              type: 'success',
              message: `تم توثيق الحساب بنجاح عبر خوادم BIGO LBS (UID: ${data.verifiedBigoUid || data.account?.bigoId || ''})!`
            });
            setAccountToast(`تم تسجيل الدخول بنجاح عبر ${currentProvider.name}`);
            onRefreshAccounts();
            if (data.account?.id && onSelectAccount) {
              onSelectAccount(data.account.id);
            }
          } else {
            setSocialLoginFeedback({
              type: 'error',
              message: data?.message || 'فشل التوثيق عبر الحافظة.'
            });
          }
        } catch (err: any) {
          setSocialLoginFeedback({ type: 'error', message: 'خطأ أثناء الاتصال: ' + err.message });
        } finally {
          setDirectTokenLoading(false);
        }
      } else {
        setSocialLoginFeedback({
          type: 'error',
          message: 'الحافظة فارغة! يرجى نسخ كوكيز جلسة المتصفح أولاً ثم المحاولة.'
        });
      }
    } catch {
      setSocialLoginFeedback({
        type: 'error',
        message: 'تعذر قراءة الحافظة تلقائياً. يرجى لصق الكوكيز يدوياً داخل الحقل (Ctrl+V).'
      });
    }
  };

  const handleDirectSocialLogin = async () => {
    if (!socialTokenInput.trim()) {
      setSocialLoginFeedback({ type: 'error', message: 'يرجى إدخال التوكن (OAuth Token / ID Token / Cookies) لحساب ' + currentProvider.name });
      return;
    }
    const val = socialTokenInput.trim();
    setDirectTokenLoading(true);
    setSocialLoginFeedback(null);
    try {
      // If input contains '=' or ';', it is a cookie string
      if (val.includes('=') || val.includes(';')) {
        const detectRes = await fetch('/api/auth/social/auto-detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookies: val, provider: currentProvider.id })
        });
        const detectData = await detectRes.json();
        if (detectData?.success && detectData.account) {
          setSocialLoginFeedback({
            type: 'success',
            message: `تم توثيق وتأكيد جلسة ${currentProvider.name} بنجاح! UID: ${detectData.account.bigoId || detectData.account.uid} (${detectData.account.displayName || ''})`
          });
          setAccountToast(`تم تسجيل الدخول بنجاح عبر ${currentProvider.name}`);
          onRefreshAccounts();
          if (detectData.account.id && onSelectAccount) {
            onSelectAccount(detectData.account.id);
          }
          return;
        } else {
          setSocialLoginFeedback({
            type: 'error',
            message: detectData?.message || 'الكوكيز المدخلة غير صالحة أو منتهية الصلاحية لدى خوادم BIGO.'
          });
          return;
        }
      }

      // Try Java Native LBS token
      const res = await fetch('/api/accounts/social-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: currentProvider.id,
          token: val
        })
      });
      const data = await res.json();
      if (data?.success) {
        setSocialLoginFeedback({
          type: 'success',
          message: `تم توثيق الحساب بنجاح عبر خوادم BIGO LBS (UID: ${data.verifiedBigoUid || data.account?.bigoId || ''})!`
        });
        setAccountToast(`تم تسجيل الدخول بنجاح عبر ${currentProvider.name}`);
        onRefreshAccounts();
        if (data.localAccountId && onSelectAccount) {
          onSelectAccount(data.localAccountId);
        }
      } else {
        const detectRes = await fetch('/api/auth/social/auto-detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: val, provider: currentProvider.id })
        });
        const detectData = await detectRes.json();
        if (detectData?.success && detectData.account) {
          setSocialLoginFeedback({
            type: 'success',
            message: `تم توثيق حساب ${currentProvider.name} بنجاح (UID: ${detectData.account.bigoId || detectData.account.uid})!`
          });
          setAccountToast(`تم تسجيل الدخول بنجاح عبر ${currentProvider.name}`);
          onRefreshAccounts();
          if (detectData.account.id && onSelectAccount) {
            onSelectAccount(detectData.account.id);
          }
        } else {
          setSocialLoginFeedback({
            type: 'error',
            message: data?.message || detectData?.message || 'رفض سيرفر BIGO LBS التوكن المدخل. تحقق من صلاحية التوكن أو الصق الكوكيز مباشرة.'
          });
        }
      }
    } catch (err: any) {
      setSocialLoginFeedback({ type: 'error', message: `خطأ في الاتصال: ${err.message}` });
    } finally {
      setDirectTokenLoading(false);
    }
  };

  const handleCancelOAuth = async () => {
    if (oauthPollTimerRef.current) {
      clearInterval(oauthPollTimerRef.current);
      oauthPollTimerRef.current = null;
    }
    setOauthLoading(false);
    try {
      await fetch('/api/auth/social/cancel', { method: 'POST' });
    } catch {}
    setSocialLoginFeedback({
      type: 'idle',
      message: 'تم إلغاء عملية تسجيل الدخول وإغلاق النافذة بنجاح. يمكنك المحاولة مجدداً أو لصق الكوكيز مباشرة.'
    });
  };

  const handleAutoDetectSession = async () => {
    setDetectingSessionLoading(true);
    setSocialLoginFeedback({
      type: 'idle',
      message: 'جارٍ البحث عن جلسات Google / BIGO المفتوحة في المتصفح والتحقق منها...'
    });
    try {
      const res = await fetch('/api/auth/social/auto-detect', { method: 'POST' });
      const data = await res.json();
      if (data?.success && data.account) {
        setSocialLoginFeedback({
          type: 'success',
          message: `تم اكتشاف وتوثيق الجلسة بنجاح! UID: ${data.account.bigoId || data.account.uid} (${data.account.displayName || ''})`
        });
        setAccountToast('تم التقاط جلسة Google بنجاح!');
        onRefreshAccounts();
        if (data.account.id && onSelectAccount) {
          onSelectAccount(data.account.id);
        }
        setLoginMethodTab('vault');
      } else {
        setSocialLoginFeedback({
          type: 'error',
          message: data?.message || 'لم يتم العثور على جلسة مسجلة بعد. أكمل الدخول أولاً في النافذة أو أدخل التوكن/الكوكيز مباشرة.'
        });
      }
    } catch (err: any) {
      setSocialLoginFeedback({
        type: 'error',
        message: 'خطأ أثناء فحص الجلسة: ' + err.message
      });
    } finally {
      setDetectingSessionLoading(false);
    }
  };

  const handleLaunchSocialOAuth = async (providerId: string) => {
    const prov = ALL_GLOBAL_PROVIDERS.find(p => p.id === providerId) || currentProvider;
    setActiveProviderId(prov.id);
    setOauthLoading(true);
    setSocialLoginFeedback({
      type: 'idle',
      message: `جاري فتح بوابة تسجيل الدخول الرسمية لـ BIGO (${prov.name})...`
    });

    try {
      // 1. Open official BIGO login portal window directly on https://www.bigo.tv/mobileLoginPage
      const width = 640;
      const height = 750;
      const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
      const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
      
      const popup = window.open(
        'https://www.bigo.tv/mobileLoginPage',
        `bigo_portal_${prov.id}`,
        `width=${width},height=${height},left=${left},top=${top},status=0,toolbar=0,menubar=0,location=1,resizable=1`
      );

      // 2. Also trigger the backend Chrome bridge that automatically captures the session
      try {
        await fetch('/api/auth/social/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: prov.id })
        });
      } catch {}

      setSocialLoginFeedback({
        type: 'idle',
        message: `تم فتح بوابة BIGO الرسمية المعتمدة. اختر حساب ${prov.name} الخاص بك داخل النافذة لإتمام الربط التلقائي...`
      });

      // 3. Poll backend for completed session
      if (oauthPollTimerRef.current) {
        clearInterval(oauthPollTimerRef.current);
      }
      let attempts = 0;
      oauthPollTimerRef.current = setInterval(async () => {
        attempts++;
        if (attempts > 90) {
          if (oauthPollTimerRef.current) clearInterval(oauthPollTimerRef.current);
          oauthPollTimerRef.current = null;
          setOauthLoading(false);
          setSocialLoginFeedback({
            type: 'idle',
            message: 'انتهت مهلة الانتظار. إذا قمت بتسجيل الدخول في المتصفح، يمكنك نسخ الكوكيز ولصقها في الحقل المباشر بالأسفل فوراً.'
          });
          return;
        }

        // Check if user manually closed popup
        if (popup && popup.closed && attempts > 4) {
          try {
            const detectRes = await fetch('/api/auth/social/auto-detect', { method: 'POST' });
            const detectData = await detectRes.json();
            if (detectData?.success) {
              if (oauthPollTimerRef.current) clearInterval(oauthPollTimerRef.current);
              oauthPollTimerRef.current = null;
              setSocialLoginFeedback({
                type: 'success',
                message: `تم توثيق وربط حساب ${prov.name} بنجاح!`
              });
              setAccountToast(`تم تسجيل الدخول بنجاح عبر ${prov.name}`);
              setOauthLoading(false);
              onRefreshAccounts();
              return;
            }
          } catch {}
          if (oauthPollTimerRef.current) clearInterval(oauthPollTimerRef.current);
          oauthPollTimerRef.current = null;
          setOauthLoading(false);
          setSocialLoginFeedback({
            type: 'idle',
            message: 'تم إغلاق نافذة تسجيل الدخول. يمكنك نسخ الكوكيز من المتصفح ولصقها في الحقل المباشر أدناه فوراً.'
          });
          return;
        }

        try {
          const statusRes = await fetch('/api/auth/social/status');
          const statusData = await statusRes.json();
          if (statusData?.success) {
            if (statusData.step === 'SUCCESS') {
              if (oauthPollTimerRef.current) clearInterval(oauthPollTimerRef.current);
              oauthPollTimerRef.current = null;
              setSocialLoginFeedback({
                type: 'success',
                message: `تم توثيق وربط حساب ${prov.name} بنجاح عبر خوادم BIGO الرسمية!`
              });
              setAccountToast(`تم تسجيل الدخول بنجاح عبر ${prov.name}`);
              setOauthLoading(false);
              onRefreshAccounts();
              if (popup && !popup.closed) {
                try { popup.close(); } catch {}
              }
            } else if (statusData.step === 'ERROR' || statusData.step === 'CANCELLED') {
              if (oauthPollTimerRef.current) clearInterval(oauthPollTimerRef.current);
              oauthPollTimerRef.current = null;
              setOauthLoading(false);
              setSocialLoginFeedback({
                type: 'error',
                message: statusData.message || `تم إلغاء أو توقف تسجيل الدخول عبر ${prov.name}. يمكنك استخدام التوثيق المباشر بالكوكيز بالأسفل.`
              });
            } else if (statusData.step === 'ENTER_EMAIL') {
              setSocialLoginFeedback({
                type: 'idle',
                message: 'نافذة Chrome فتحت على جهازك: اكتب بريد Google فيها، أو الأسهل: انسخ كوكيز حسابك والصقها بالأسفل فوراً!'
              });
            } else if (statusData.step === 'CHOOSE_ACCOUNT') {
              setSocialLoginFeedback({
                type: 'idle',
                message: 'اختر حساب Google الخاص بك داخل نافذة Chrome المفتوحة لإتمام الربط...'
              });
            } else if (statusData.step === 'ENTER_PASSWORD') {
              setSocialLoginFeedback({
                type: 'idle',
                message: 'أدخل كلمة مرور حسابك داخل نافذة Chrome المفتوحة...'
              });
            } else if (statusData.step === '2FA_PROMPT') {
              setSocialLoginFeedback({
                type: 'idle',
                message: 'تأكيد أمني (2FA): وافق على الإشعار المرسل لهاتفك لإتمام التوثيق...'
              });
            } else if (statusData.message && statusData.step !== 'IDLE') {
              setSocialLoginFeedback({
                type: 'idle',
                message: statusData.message
              });
            }
          }
        } catch {}
      }, 1500);

    } catch (err: any) {
      setSocialLoginFeedback({
        type: 'error',
        message: `خطأ في الاتصال: ${err.message}`
      });
      setOauthLoading(false);
    }
  };

  const currentCountry = countries.find(c => c.iso2 === selectedIso) || {
    iso2: 'LB',
    name: 'Lebanon',
    dialCode: '961',
    flag: '🇱🇧'
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast Alert */}
      {accountToast && (
        <div className="fixed top-5 right-5 z-50 p-4 rounded-2xl bg-gradient-to-r from-emerald-950 to-slate-900 border border-emerald-500/50 text-emerald-200 text-xs flex items-center gap-3 shadow-2xl animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="font-semibold">{accountToast}</span>
          <button
            type="button"
            onClick={() => setAccountToast(null)}
            className="text-slate-400 hover:text-ink ml-2 p-1 rounded-lg hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TOP HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-[#0B1020]/80 border border-[#1E293B] backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#22C7D9] to-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Smartphone className="w-6 h-6 text-[#0B1020]" />
          </div>
          <div>
            <h1 className="text-base font-black text-ink flex items-center gap-2">
              <span>BIGO LIVE Authentic Multi-Country Authentication</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                جميع دول العالم · بدون أي Tokens
              </span>
            </h1>
            <p className="text-xs text-slate-400">
              دعم كافة طرق الدخول الرسمية لجميع الدول: هاتف، رسائل SMS، واتساب، معرف BIGO ID، مسح QR، وكافة المنصات العالمية
            </p>
          </div>
        </div>

        {/* Global Vault Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchLoginTab('vault')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border transition cursor-pointer ${
              loginMethodTab === 'vault'
                ? 'bg-[#22C7D9] text-[#0B1020] border-[#22C7D9]'
                : 'bg-[#162033] hover:bg-[#1E293B] text-slate-300 border-[#24324A]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>الحسابات النشطة ({validAccounts.length})</span>
          </button>
        </div>
      </div>

      {/* PRIMARY FULL-WIDTH ACCOUNTS CONTROL NAVIGATION TABS */}
      <div className="p-2 rounded-2xl bg-[#0B1020]/90 border border-[#24324A] shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
          {/* TAB 1: ALL ACCOUNTS & CONTROL */}
          <button
            type="button"
            onClick={() => switchLoginTab('vault')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'vault'
                ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-lg shadow-cyan-500/20 scale-[1.02]'
                : 'bg-[#162033] text-slate-300 hover:text-ink hover:bg-slate-800/80 border border-[#24324A]/60'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>إدارة وجميع الحسابات</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              loginMethodTab === 'vault' ? 'bg-[#0B1020] text-cyan-300' : 'bg-slate-800 text-slate-300'
            }`}>
              {validAccounts.length}
            </span>
          </button>

          {/* TAB 2: PHONE / ID LOGIN */}
          <button
            type="button"
            onClick={() => switchLoginTab('phone')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'phone'
                ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-lg shadow-cyan-500/20 scale-[1.02]'
                : 'bg-[#162033] text-slate-300 hover:text-ink hover:bg-slate-800/80 border border-[#24324A]/60'
            }`}
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>دخول هاتف / ID</span>
          </button>

          {/* TAB 3: SMS OTP LOGIN */}
          <button
            type="button"
            onClick={() => switchLoginTab('otp')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'otp'
                ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-lg shadow-cyan-500/20 scale-[1.02]'
                : 'bg-[#162033] text-slate-300 hover:text-ink hover:bg-slate-800/80 border border-[#24324A]/60'
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>رمز تحقق SMS / WhatsApp</span>
          </button>

          {/* TAB 4: NEW ACCOUNT SIGNUP */}
          <button
            type="button"
            onClick={() => switchLoginTab('signup')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'signup'
                ? 'bg-gradient-to-r from-emerald-400 to-teal-400 text-[#0B1020] shadow-lg shadow-emerald-500/20 scale-[1.02]'
                : 'bg-[#162033] text-emerald-300 hover:text-ink hover:bg-emerald-950/40 border border-emerald-500/30'
            }`}
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>+ إنشاء حساب جديد (Signup)</span>
          </button>

          {/* TAB 5: DIRECT PASSWORD MANAGER */}
          <button
            type="button"
            onClick={() => switchLoginTab('update_pwd')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'update_pwd'
                ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-[#0B1020] shadow-lg shadow-amber-500/20 scale-[1.02]'
                : 'bg-[#162033] text-amber-300 hover:text-ink hover:bg-amber-950/40 border border-amber-500/30'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>تعديل كلمة المرور (Direct LBS)</span>
          </button>

          {/* TAB 6: QR CODE LOGIN */}
          <button
            type="button"
            onClick={() => switchLoginTab('qr')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'qr'
                ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-lg shadow-cyan-500/20 scale-[1.02]'
                : 'bg-[#162033] text-slate-300 hover:text-ink hover:bg-slate-800/80 border border-[#24324A]/60'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>مسح كود QR</span>
          </button>

          {/* TAB 7: SOCIAL LOGIN */}
          <button
            type="button"
            onClick={() => switchLoginTab('social')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              loginMethodTab === 'social'
                ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-lg shadow-cyan-500/20 scale-[1.02]'
                : 'bg-[#162033] text-slate-300 hover:text-ink hover:bg-slate-800/80 border border-[#24324A]/60'
            }`}
          >
            <Globe className="w-4 h-4 shrink-0" />
            <span>دخول المنصات (Social)</span>
          </button>
        </div>
      </div>

      {/* MAIN TWO-COLUMN / MOBILE PHONE LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* CENTERED SMARTPHONE APP SHELL */}
        <div className={loginMethodTab === 'vault' ? 'lg:col-span-12' : 'lg:col-span-8 xl:col-span-7 lg:col-start-3 xl:col-start-3'}>
          <div className="relative mx-auto rounded-[38px] bg-[#070B14] border-4 border-[#1E293B] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.85)] overflow-hidden">
            
            {/* Status Bar */}
            <div className="px-6 pt-3 pb-2 flex items-center justify-between text-[11px] text-slate-400 font-mono select-none border-b border-white/5">
              <span>9:41</span>
              <div className="w-24 h-4 rounded-full bg-black/60 mx-auto" />
              <div className="flex items-center gap-1.5 text-slate-300">
                <span className="text-[10px] font-bold">5G</span>
                <Wifi className="w-3.5 h-3.5" />
                <Battery className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Header / Brand Splash */}
            <div className="px-6 pt-5 pb-3 text-center space-y-1.5">
              <div className="relative inline-block">
                <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-[#22C7D9] via-cyan-400 to-sky-500 p-0.5 shadow-xl shadow-cyan-500/25 mx-auto">
                  <div className="w-full h-full rounded-[22px] bg-[#0B1020] flex items-center justify-center">
                    <span className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-[#22C7D9]">
                      BG
                    </span>
                  </div>
                </div>
                <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-[#0B1020] flex items-center justify-center">
                  <Sparkles className="w-2.5 h-2.5 text-ink" />
                </div>
              </div>

              <div>
                <h2 className="text-xl font-black text-ink tracking-tight">BIGO LIVE</h2>
                <p className="text-xs text-slate-400 font-medium">تسجيل الدخول إلى حسابك | Sign In</p>
              </div>
            </div>

            {/* 6 PRIMARY MOBILE TABS */}
            <div className="px-6 mb-4">
              <div className="grid grid-cols-6 p-1 rounded-2xl bg-[#0F172A] border border-[#1E293B] text-xs font-bold">
                <button
                  type="button"
                  onClick={() => switchLoginTab('phone')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'phone'
                      ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-md'
                      : 'text-slate-400 hover:text-ink'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span className="text-[10px]">دخول هاتف</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchLoginTab('otp')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'otp'
                      ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-md'
                      : 'text-slate-400 hover:text-ink'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="text-[10px]">كود OTP</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchLoginTab('update_pwd')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'update_pwd'
                      ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-[#0B1020] shadow-md'
                      : 'text-amber-400 hover:text-amber-300'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span className="text-[10px]">تحديث باسورد</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchLoginTab('signup')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'signup'
                      ? 'bg-gradient-to-r from-emerald-400 to-teal-400 text-[#0B1020] shadow-md'
                      : 'text-emerald-400 hover:text-emerald-300'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span className="text-[10px]">حساب جديد</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchLoginTab('qr')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'qr'
                      ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-md'
                      : 'text-slate-400 hover:text-ink'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span className="text-[10px]">مسح QR</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchLoginTab('social')}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    loginMethodTab === 'social'
                      ? 'bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] shadow-md'
                      : 'text-slate-400 hover:text-ink'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span className="text-[10px]">المنصات</span>
                </button>
              </div>
            </div>

            {/* TAB CONTENTS */}
            <div className="px-6 pb-8 space-y-4">

              {/* ======================================================== */}
              {/* TAB 1: PHONE OR BIGO ID / EMAIL + PASSWORD               */}
              {/* ======================================================== */}
              {loginMethodTab === 'phone' && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (phoneInputType === 'email_id' && emailOrId.trim()) {
                      if (!emailOrId.includes('@')) {
                        setPhone(emailOrId.trim().replace(/[^0-9]/g, ''));
                      }
                    }
                    handleLoginSubmit(e);
                  }}
                  className="space-y-4"
                >
                  {/* Mode switcher: Phone vs BIGO ID / Email */}
                  <div className="flex items-center justify-center p-1 rounded-xl bg-[#0F172A] border border-[#1E293B] text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setPhoneInputType('phone')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        phoneInputType === 'phone'
                          ? 'bg-[#162033] text-[#22C7D9] shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>رقم الهاتف (جميع الدول)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhoneInputType('email_id')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        phoneInputType === 'email_id'
                          ? 'bg-[#162033] text-[#22C7D9] shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>معرف BIGO ID أو البريد</span>
                    </button>
                  </div>

                  {phoneInputType === 'phone' ? (
                    /* Phone number input with country selector */
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-300">
                        رقم الهاتف / Phone Number
                      </label>
                      <div className="flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-[#22C7D9] transition overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setIsCountryModalOpen(true)}
                          className="px-3.5 py-3 flex items-center gap-1.5 bg-[#162033] hover:bg-[#1E293B] border-r border-[#1E293B] text-xs font-bold text-slate-200 transition shrink-0 cursor-pointer"
                        >
                          <span className="text-base">{currentCountry.flag}</span>
                          <span className="font-mono text-[#22C7D9]">+{countryCode}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
                        </button>

                        <input
                          type="tel"
                          value={phone}
                          onChange={e => setPhone(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="55501234"
                          className="w-full bg-transparent px-3.5 py-3 text-sm text-ink font-mono placeholder-slate-500 outline-none"
                          required
                          autoFocus
                        />

                        {phone && (
                          <button
                            type="button"
                            onClick={() => setPhone('')}
                            className="px-3 text-slate-500 hover:text-slate-300"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* BIGO ID or Email input */
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-300">
                        معرّف الحساب (BIGO ID) أو البريد الإلكتروني المسجل
                      </label>
                      <div className="flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-[#22C7D9] transition px-3.5 py-1">
                        <Fingerprint className="w-4 h-4 text-[#22C7D9] mr-2 shrink-0" />
                        <input
                          type="text"
                          value={emailOrId}
                          onChange={e => setEmailOrId(e.target.value.trim())}
                          placeholder="e.g. 519501595 or admin@example.invalid"
                          className="w-full bg-transparent py-2.5 text-sm text-ink font-mono placeholder-slate-500 outline-none"
                          required
                          autoFocus
                        />
                      </div>
                      {emailOrId.includes('@') && (
                        <div className="p-3.5 rounded-2xl bg-cyan-950/40 border border-[#22C7D9]/40 text-cyan-200 text-xs space-y-2 text-right">
                          <div className="font-bold flex items-center justify-end gap-1.5 text-cyan-300">
                            <span>تسجيل الدخول المباشر بحساب Google</span>
                            <Sparkles className="w-4 h-4 text-[#22C7D9] shrink-0" />
                          </div>
                          <p className="text-slate-300 leading-relaxed text-[11px]">
                            في تطبيق BIGO LIVE، حسابات Google لا تحتاج كلمة مرور أو كود تحقق. يمكنك الدخول فوراً بضغطة واحدة:
                          </p>
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setIsGoogleModalOpen(true)}
                              className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#22C7D9] to-cyan-400 text-[#0B1020] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-lg hover:brightness-110 transition"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>دخول فوري بـ Google</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => switchLoginTab('qr')}
                              className="py-2.5 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold border border-emerald-500/40 text-xs flex items-center justify-center gap-1.5 cursor-pointer transition shadow"
                            >
                              <QrCode className="w-3.5 h-3.5 text-emerald-400" />
                              <span>مسح QR بكاميرا التطبيق</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Password Field */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-slate-300">كلمة المرور / Password</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpPurpose('forgot_password');
                            switchLoginTab('otp');
                          }}
                          className="text-[#22C7D9] hover:underline"
                        >
                          رمز استعادة (SMS)
                        </button>
                        <span className="text-slate-600">|</span>
                        <button
                          type="button"
                          onClick={() => switchLoginTab('update_pwd')}
                          className="text-amber-400 hover:underline font-bold"
                        >
                          تحديث كلمة المرور مباشرة
                        </button>
                      </div>
                    </div>

                    <div className="relative flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-[#22C7D9] transition">
                      <div className="pl-3.5 text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="أدخل كلمة مرور BIGO الخاصة بحسابك"
                        className="w-full bg-transparent px-3 py-3 pr-10 text-sm text-ink placeholder-slate-500 outline-none"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 text-slate-400 hover:text-ink cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Expected BIGO UID (Optional) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>BIGO UID المتوقع (اختياري للتحقق من الهوية)</span>
                      <span className="font-mono text-cyan-400">PCS_LoginLbs</span>
                    </div>
                    <input
                      type="text"
                      value={expectedId}
                      onChange={e => setExpectedId(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="e.g. 519501595"
                      className="w-full bg-[#0F172A] border border-[#1E293B] rounded-xl px-3 py-2 text-xs text-ink font-mono placeholder-slate-600 outline-none focus:border-[#22C7D9]"
                    />
                  </div>

                  {/* Alerts */}
                  {authError && (
                    <div className="p-3 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                        <span>{authError}</span>
                      </div>
                      {(authError.includes('421') || authError.includes('Second Authentication')) && (
                        <div className="pt-2 border-t border-rose-500/30 space-y-2.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-amber-300">
                            <span className="flex items-center gap-1.5">
                              <Shield className="w-3.5 h-3.5 text-amber-400" />
                              <span>أدخل كود الـ 2FA (6 أرقام — كلمة سر المحفظة/الأمان)</span>
                            </span>
                            {securityUid && <span className="font-mono text-[10px] text-cyan-300">UID: {securityUid}</span>}
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={inline2faPin}
                              onChange={e => setInline2faPin(e.target.value.replace(/[^0-9]/g, ''))}
                              placeholder="6 أرقام (مثال: 180118)"
                              className="flex-1 bg-[#0B1020] border border-amber-400/50 rounded-xl px-3 py-2.5 text-sm text-center text-ink tracking-widest font-mono placeholder-slate-500 outline-none focus:border-amber-300"
                            />
                            <button
                              type="button"
                              onClick={handleInline2faVerify}
                              disabled={inline2faLoading || inline2faPin.trim().length !== 6}
                              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-110 text-[#0B1020] font-black text-xs shrink-0 transition cursor-pointer disabled:opacity-40"
                            >
                              {inline2faLoading ? 'جارٍ التحقق...' : 'تأكيد 2FA'}
                            </button>
                          </div>

                          {inline2faError && (
                            <div className="text-[11px] text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2.5 py-1.5">
                              {inline2faError}
                            </div>
                          )}
                          {inline2faSuccess && (
                            <div className="text-[11px] text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 rounded-lg px-2.5 py-1.5">
                              {inline2faSuccess}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              const m = authError.match(/(?:UID|Security UID)\s+(\d{5,15})/i);
                              if (m && m[1]) setSecurityUid(m[1]);
                              setOtpPurpose('login');
                              setSecondAuthMode('sms');
                              switchLoginTab('otp');
                            }}
                            className="w-full py-1.5 text-[11px] text-cyan-300 hover:text-cyan-200 hover:underline text-center cursor-pointer"
                          >
                            أو التحقق عبر كود SMS (AuthType 10) &rarr;
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {authSuccess && (
                    <div className="p-3 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                      <span>{authSuccess}</span>
                    </div>
                  )}

                  {/* Big Glowing Login Button */}
                  <button
                    type="submit"
                    disabled={authLoading || !phone.trim() || !password.trim()}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#22C7D9] via-cyan-400 to-sky-500 hover:brightness-110 active:scale-[0.99] text-[#0B1020] font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-cyan-500/25 transition cursor-pointer disabled:opacity-40"
                  >
                    {authLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ تسجيل الدخول عبر LBS...</span>
                      </>
                    ) : (
                      <>
                        <LogIn className="w-4 h-4" />
                        <span>تسجيل الدخول | Log In</span>
                      </>
                    )}
                  </button>

                  {/* Social Quick Login Row - Exactly like BIGO Live Mobile App */}
                  <div className="pt-3 border-t border-slate-800/80 space-y-2">
                    <div className="text-center text-[11px] text-slate-400 font-medium">
                      أو تسجيل الدخول بنقرة واحدة عبر:
                    </div>
                    <div className="flex items-center justify-center gap-3">
                      {/* Google Button */}
                      <button
                        type="button"
                        onClick={() => setIsGoogleModalOpen(true)}
                        title="تسجيل الدخول عبر Google (Gmail)"
                        className="w-10 h-10 rounded-full bg-white hover:brightness-110 active:scale-95 flex items-center justify-center shadow-md transition cursor-pointer"
                      >
                        <svg className="w-5 h-5" viewBox="0 0 24 24">
                          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.88c2.27-2.09 3.665-5.17 3.665-9.14z"/>
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.04c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.13C3.26 21.36 7.33 24 12 24z"/>
                          <path fill="#FBBC05" d="M5.28 14.28c-.25-.72-.38-1.49-.38-2.28s.13-1.56.38-2.28V6.59H1.26C.46 8.19 0 9.99 0 12s.46 3.81 1.26 5.41l4.02-3.13z"/>
                          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.26 6.59l4.02 3.13c.95-2.83 3.6-4.97 6.72-4.97z"/>
                        </svg>
                      </button>

                      {/* QR Code Scanner */}
                      <button
                        type="button"
                        onClick={() => switchLoginTab('qr')}
                        title="مسح رمز الـ QR بكاميرا التطبيق"
                        className="w-10 h-10 rounded-full bg-[#162033] hover:bg-[#1E293B] border border-[#22C7D9]/40 text-[#22C7D9] active:scale-95 flex items-center justify-center shadow transition cursor-pointer"
                      >
                        <QrCode className="w-5 h-5" />
                      </button>

                      {/* Facebook */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProviderId('facebook');
                          switchLoginTab('social');
                        }}
                        title="فيسبوك / Facebook"
                        className="w-10 h-10 rounded-full bg-[#1877F2] hover:brightness-110 active:scale-95 text-white flex items-center justify-center font-black text-sm shadow transition cursor-pointer"
                      >
                        f
                      </button>

                      {/* Apple */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProviderId('apple');
                          switchLoginTab('social');
                        }}
                        title="أبل / Apple"
                        className="w-10 h-10 rounded-full bg-black border border-slate-700 hover:border-slate-500 active:scale-95 text-white flex items-center justify-center text-xs shadow transition cursor-pointer"
                      >
                        
                      </button>

                      {/* Twitter / X */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProviderId('twitter');
                          switchLoginTab('social');
                        }}
                        title="منصة X / Twitter"
                        className="w-10 h-10 rounded-full bg-slate-900 border border-slate-700 hover:border-slate-500 active:scale-95 text-ink flex items-center justify-center font-bold text-xs shadow transition cursor-pointer"
                      >
                        𝕏
                      </button>
                    </div>

                    <div className="pt-2 flex items-center justify-between text-xs text-slate-400">
                      <button
                        type="button"
                        onClick={() => switchLoginTab('qr')}
                        className="text-[#22C7D9] hover:underline flex items-center gap-1 font-bold"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>دخول سريع بمسح QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => switchLoginTab('social')}
                        className="text-slate-400 hover:text-ink flex items-center gap-1"
                      >
                        <span>منصات التواصل لجميع الدول &rarr;</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* ======================================================== */}
              {/* TAB 2: SMS OR WHATSAPP OTP VERIFICATION (NO TOKENS)      */}
              {/* ======================================================== */}
              {loginMethodTab === 'otp' && (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  {/* Protocol Notice for SMS / WhatsApp OTP */}
                  <div className="p-3.5 rounded-2xl bg-cyan-950/40 border border-[#22C7D9]/40 text-cyan-200 text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-cyan-300">
                      <Sparkles className="w-4 h-4 text-[#22C7D9] shrink-0" />
                      <span>التحقق والرمز عبر BIGO LBS (PGetPINCode URI 256001)</span>
                    </div>
                    <div className="text-[11px] text-slate-300">
                      اختر الغرض (تسجيل الدخول أو استعادة الحساب / نسيت كلمة المرور). في حال واجهت كود 525 (قناة غير طبيعية)، يمكنك استخدام زر "تحديث كلمة المرور المباشر" فوراً بدون الحاجة لـ SMS.
                    </div>
                  </div>

                  {/* Purpose Switcher: Login OTP vs Forgot Password OTP */}
                  <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0F172A] border border-[#1E293B] text-xs font-bold gap-1">
                    <button
                      type="button"
                      onClick={() => setOtpPurpose('login')}
                      className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        otpPurpose === 'login'
                          ? 'bg-[#162033] text-[#22C7D9] border border-[#22C7D9]/30 shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>تسجيل دخول برمز SMS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtpPurpose('forgot_password')}
                      className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        otpPurpose === 'forgot_password'
                          ? 'bg-amber-950/40 text-amber-300 border border-amber-500/40 shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>نسيت كلمة المرور (استعادة)</span>
                    </button>
                  </div>

                  {/* Channel Switcher: SMS vs WhatsApp */}
                  <div className="flex items-center justify-center p-1 rounded-xl bg-[#0F172A] border border-[#1E293B] text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setOtpDeliveryChannel('sms')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        otpDeliveryChannel === 'sms'
                          ? 'bg-[#162033] text-[#22C7D9] shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>رسالة نصية قصيرة (SMS)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtpDeliveryChannel('whatsapp')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        otpDeliveryChannel === 'whatsapp'
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 shadow'
                          : 'text-slate-400 hover:text-ink'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span>عبر واتساب (WhatsApp)</span>
                    </button>
                  </div>

                  {/* Phone input with country picker */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300">
                      رقم الهاتف لاستلام الكود
                    </label>
                    <div className="flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-[#22C7D9] transition overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setIsCountryModalOpen(true)}
                        className="px-3.5 py-3 flex items-center gap-1.5 bg-[#162033] hover:bg-[#1E293B] border-r border-[#1E293B] text-xs font-bold text-slate-200 transition shrink-0 cursor-pointer"
                      >
                        <span className="text-base">{currentCountry.flag}</span>
                        <span className="font-mono text-[#22C7D9]">+{countryCode}</span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
                      </button>

                      <input
                        type="tel"
                        autoComplete="off"
                        value={phone.includes('@') ? '' : phone.replace(/[^0-9]/g, '')}
                        onChange={e => {
                          const val = e.target.value;
                          if (val.includes('@')) {
                            setIsGoogleModalOpen(true);
                          } else {
                            setPhone(val.replace(/[^0-9]/g, ''));
                          }
                        }}
                        placeholder="55501234"
                        className="w-full bg-transparent px-3.5 py-3 text-sm text-ink font-mono placeholder-slate-500 outline-none"
                        required
                      />
                    </div>
                  </div>

                  {/* 2FA Security UID & Mode (Auto-populated on 421) */}
                  <div className="p-3 rounded-2xl bg-[#0F172A]/80 border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-300 flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-amber-400" />
                        <span>Security UID (للتحقق الثنائي 421 فقط)</span>
                      </span>
                      {securityUid && (
                        <button
                          type="button"
                          onClick={() => setSecurityUid('')}
                          className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                        >
                          مسح
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={securityUid}
                      onChange={e => setSecurityUid(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="اختياري — يتعبأ تلقائياً عند طلب 2FA (مثال: 508757755)"
                      className="w-full bg-[#0B1020] border border-[#1E293B] rounded-xl px-3 py-2 text-xs text-amber-300 font-mono placeholder-slate-600 outline-none focus:border-amber-400"
                    />
                    {securityUid.trim().length >= 5 && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setSecondAuthMode('sms')}
                          className={`py-1.5 rounded-lg border transition cursor-pointer ${
                            secondAuthMode === 'sms'
                              ? 'bg-cyan-950/60 border-[#22C7D9]/50 text-[#22C7D9]'
                              : 'bg-[#0B1020] border-slate-800 text-slate-400'
                          }`}
                        >
                          كود SMS (AuthType 10)
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecondAuthMode('pay_pwd')}
                          className={`py-1.5 rounded-lg border transition cursor-pointer ${
                            secondAuthMode === 'pay_pwd'
                              ? 'bg-amber-950/60 border-amber-500/50 text-amber-300'
                              : 'bg-[#0B1020] border-slate-800 text-slate-400'
                          }`}
                        >
                          كلمة سر الأمان (AuthType 11)
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 6-digit Code input + Send Code button */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-slate-300">
                        {securityUid.trim().length >= 5 && secondAuthMode === 'pay_pwd'
                          ? 'كود المحفظة / كلمة سر الأمان (6 أرقام)'
                          : 'رمز التحقق المكون من 6 أرقام'}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {securityUid.trim().length >= 5 && secondAuthMode === 'pay_pwd'
                          ? 'AuthType 11 — Security / Wallet PIN'
                          : (otpDeliveryChannel === 'whatsapp' ? 'سيصلك الكود على WhatsApp' : 'سيصلك الكود عبر SMS')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-[#22C7D9] transition">
                        <input
                          type="text"
                          maxLength={6}
                          value={smsCode}
                          onChange={e => setSmsCode(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="6 أرقام..."
                          className="w-full bg-transparent px-4 py-3 text-sm text-center text-ink tracking-widest font-mono placeholder-slate-600 outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRequestOtp()}
                        disabled={smsRequestLoading || resendCooldown > 0 || !phone.trim()}
                        className={`px-4 py-3 rounded-2xl border font-bold text-xs shrink-0 transition cursor-pointer disabled:opacity-40 ${
                          otpPurpose === 'forgot_password'
                            ? 'bg-amber-950/40 hover:bg-amber-900/60 border-amber-500/40 text-amber-300'
                            : otpDeliveryChannel === 'whatsapp'
                            ? 'bg-emerald-950/40 hover:bg-emerald-900/60 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#162033] hover:bg-[#1E293B] border-[#22C7D9]/40 text-[#22C7D9]'
                        }`}
                      >
                        {smsRequestLoading ? (
                          <RefreshCw className="w-4 h-4 animate-spin mx-auto" />
                        ) : resendCooldown > 0 ? (
                          `انتظر ${resendCooldown}s`
                        ) : (
                          otpPurpose === 'forgot_password'
                            ? 'طلب كود الاستعادة'
                            : otpDeliveryChannel === 'whatsapp' ? 'إرسال عبر WhatsApp' : 'إرسال الرمز'
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Feedback */}
                  {smsFeedback && (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                        smsFeedback.type === 'success'
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                      }`}
                    >
                      {smsFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                      )}
                      <div className="flex-1 space-y-2.5">
                        <span className="leading-relaxed block">{smsFeedback.message}</span>
                        {(smsFeedback.message.includes('525') || smsFeedback.message.includes('Abnormal')) && (
                          <div className="pt-2.5 border-t border-rose-500/30 flex flex-col gap-2 text-[11px]">
                            <div className="text-amber-300 font-medium">
                              💡 خوادم BIGO أوقفت إرسال SMS لهذا الرقم حالياً (كود 525). يمكنك تجاوز ذلك مباشرة:
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  switchLoginTab('update_pwd');
                                }}
                                className="px-3 py-1.5 rounded-xl bg-amber-500/30 hover:bg-amber-500/50 text-amber-200 font-black border border-amber-500/50 cursor-pointer shadow flex items-center gap-1.5"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>تحديث كلمة المرور مباشرة بدون كود SMS</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => switchLoginTab('phone')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold border border-emerald-500/40 cursor-pointer"
                              >
                                <span>تسجيل الدخول بالهاتف وباسورد قديم/جديد</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => switchLoginTab('qr')}
                                className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-bold border border-cyan-500/40 cursor-pointer"
                              >
                                <span>مسح رمز QR من تطبيق الهاتف (فوري 100%)</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Verify & Login Button */}
                  <button
                    type="submit"
                    disabled={smsLoginLoading || !smsCode.trim() || !phone.trim()}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#22C7D9] via-cyan-400 to-sky-500 hover:brightness-110 active:scale-[0.99] text-[#0B1020] font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-cyan-500/25 transition cursor-pointer disabled:opacity-40"
                  >
                    {smsLoginLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ التحقق وتوثيق الجلسة...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>التحقق وتسجيل الدخول | Verify &amp; Sign In</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* ======================================================== */}
              {/* TAB: DIRECT PASSWORD UPDATE (V120 - NO SMS REQUIRED)     */}
              {/* ======================================================== */}
              {loginMethodTab === 'update_pwd' && (
                <form onSubmit={handleDirectPasswordUpdate} className="space-y-4">
                  {/* Notice Banner */}
                  <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-amber-300">
                      <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>تحديث كلمة المرور مباشرة عبر بروتوكول BIGO LBS (بدون كود SMS)</span>
                    </div>
                    <div className="text-[11px] text-slate-300 leading-relaxed">
                      يتيح لك هذا القسم تعيين كلمة مرور جديدة وتوثيقها فورياً مع خوادم BIGO الرسمية وتحديث الخزنة الرقمية مباشرة، مما يتجاوز مشاكل الرسائل القصيرة (Code 525).
                    </div>
                  </div>

                  {/* Target Account Selection */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-bold text-slate-300">
                      اختر الحساب المراد تحديث كلمة مروره (أو أدخل الهاتف)
                    </label>

                    {liveAccounts && liveAccounts.length > 0 && (
                      <div className="space-y-1.5">
                        <select
                          value={directPwdAccountId}
                          onChange={e => {
                            const val = e.target.value;
                            setDirectPwdAccountId(val);
                            const found = liveAccounts.find((a: any) => (a.id || a.localAccountId) === val);
                            if (found) {
                              if (found.phoneCountryCode) setCountryCode(found.phoneCountryCode);
                              if (found.phoneNumber) setPhone(found.phoneNumber.replace(/[^0-9]/g, ''));
                              else if (val.startsWith('local_acc_')) {
                                const parts = val.split('_');
                                if (parts.length >= 3) {
                                  setCountryCode(parts[2]);
                                  const ccMatch = countries.find(c => c.dialCode === parts[2]);
                                  if (ccMatch) setSelectedIso(ccMatch.iso2);
                                }
                              }
                            }
                          }}
                          className="w-full bg-[#0F172A] border border-[#1E293B] rounded-2xl px-4 py-3 text-xs text-ink outline-none focus:border-amber-400 font-mono transition"
                        >
                          <option value="">-- أو اختر حساباً موجوداً في النظام --</option>
                          {liveAccounts.map((acc: any) => (
                            <option key={acc.id || acc.localAccountId} value={acc.id || acc.localAccountId}>
                              {acc.displayName || acc.name || 'Account'} (#{acc.bigoId || acc.uid || '—'}) [{acc.id || acc.localAccountId}]
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400">
                        {directPwdAccountId ? 'رقم الهاتف المرتبط بالحساب (مسترجع تلقائياً أو أدخله للتأكيد):' : 'أو أدخل رقم الهاتف مباشرة:'}
                      </span>
                      <div className="flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-amber-400 transition overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setIsCountryModalOpen(true)}
                          className="px-3.5 py-3 flex items-center gap-1.5 bg-[#162033] hover:bg-[#1E293B] border-r border-[#1E293B] text-xs font-bold text-slate-200 transition shrink-0 cursor-pointer"
                        >
                          <span className="text-base">{currentCountry.flag}</span>
                          <span className="font-mono text-amber-300">+{countryCode}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
                        </button>

                        <input
                          type="tel"
                          value={phone.replace(/[^0-9]/g, '')}
                          onChange={e => setPhone(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder={directPwdAccountId ? "رقم الهاتف المرتبط بالحساب (اختياري، يتم جلبه من الجلسة)" : "أدخل رقم الهاتف المراد تحديث كلمة مروره"}
                          className="w-full bg-transparent px-3.5 py-3 text-sm text-ink font-mono placeholder-slate-500 outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* New Password Field */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300">
                      كلمة المرور الجديدة (6 أحرف أو أكثر)
                    </label>
                    <div className="relative flex items-center rounded-2xl bg-[#0F172A] border border-[#1E293B] focus-within:border-amber-400 transition">
                      <div className="pl-3.5 text-slate-400">
                        <Lock className="w-4 h-4 text-amber-400" />
                      </div>
                      <input
                        type={showDirectPwd ? 'text' : 'password'}
                        value={directPwdNew}
                        onChange={e => setDirectPwdNew(e.target.value)}
                        placeholder="أدخل كلمة المرور الجديدة لحسابك"
                        className="w-full bg-transparent px-3 py-3 pr-10 text-sm text-ink placeholder-slate-500 outline-none"
                        required
                        minLength={6}
                      />
                      <button
                        type="button"
                        onClick={() => setShowDirectPwd(!showDirectPwd)}
                        className="absolute left-3.5 text-slate-400 hover:text-slate-200"
                      >
                        {showDirectPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Optional 6-Digit Wallet PIN Field */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300 flex items-center justify-between">
                      <span>رمز المحفظة (6 أرقام - اختياري)</span>
                      <span className="text-[10px] text-indigo-300 font-mono">Wallet PIN (PayPwd)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={directWalletPin}
                      onChange={e => setDirectWalletPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="اتركه فارغاً للإبقاء على الرمز الحالي أو أدخل 6 أرقام (مثال: 849201)"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs font-mono tracking-widest placeholder-slate-500 outline-none focus:border-amber-400"
                      dir="ltr"
                    />
                  </div>

                  {/* Direct Password Feedback */}
                  {directPwdFeedback && (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                        directPwdFeedback.type === 'success'
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                      }`}
                    >
                      {directPwdFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                      )}
                      <div className="flex-1 space-y-1">
                        <span className="leading-relaxed block">{directPwdFeedback.message}</span>
                        {directPwdFeedback.type === 'success' && (
                          <button
                            type="button"
                            onClick={() => switchLoginTab('vault')}
                            className="mt-2 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40 hover:bg-emerald-500/30 cursor-pointer transition text-[11px]"
                          >
                            عرض الحسابات الموثقة في الخزنة &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={directPwdLoading || !directPwdNew.trim() || (!directPwdAccountId && !phone.trim())}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:brightness-110 active:scale-[0.99] text-[#0B1020] font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-amber-500/25 transition cursor-pointer disabled:opacity-40"
                  >
                    {directPwdLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ التحديث والتحقق مع خوادم BIGO...</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>تحديث وتوثيق كلمة المرور فوراً | Update Password Direct</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* ======================================================== */}
              {/* TAB: REGISTER NEW ACCOUNT (PAppUserRegister URI 770817)  */}
              {/* ======================================================== */}
              {loginMethodTab === 'signup' && (
                <form onSubmit={handleSignupSubmit} className="space-y-4">
                  {/* Protocol Notice Banner */}
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-2.5">
                    <UserPlus className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-emerald-300">
                        إنشاء حساب BIGO LIVE رسمي جديد (LBS TCP)
                      </p>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        يتم إرسال كود التفعيل (SMS OTP) والتسجيل عبر بروتوكول BIGO APK الأصيل <code className="text-emerald-300 font-mono">PAppUserRegister (URI 770817)</code> مع تعيين معرف BIGO ID موثق وجلسة مستقلة فورياً.
                      </p>
                    </div>
                  </div>

                  {/* Feedback Message */}
                  {signupFeedback.type !== 'idle' && (
                    <div
                      className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                        signupFeedback.type === 'success'
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-500/15 border border-rose-500/40 text-rose-300'
                      }`}
                    >
                      {signupFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <div className="flex-1 space-y-2">
                        <span>{signupFeedback.message}</span>
                        {signupFeedback.message.includes('525') && (
                          <div className="pt-2 border-t border-red-500/30 flex flex-wrap gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => switchLoginTab('phone')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold border border-emerald-500/40 cursor-pointer"
                            >
                              تسجيل الدخول برقم الهاتف وكلمة المرور (بدون SMS)
                            </button>
                            <button
                              type="button"
                              onClick={() => switchLoginTab('qr')}
                              className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-bold border border-cyan-500/40 cursor-pointer"
                            >
                              مسح رمز QR من تطبيق الهاتف (فوري 100%)
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Phone + Country Code */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                      <span>رقم الهاتف للتسجيل</span>
                      <span className="text-[11px] text-slate-400 font-mono">Mobile Number</span>
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setIsCountryModalOpen(true)}
                        className="px-3 py-2.5 rounded-xl bg-[#0F172A] border border-[#1E293B] text-slate-200 text-xs font-bold hover:border-emerald-500/50 flex items-center gap-1.5 transition cursor-pointer shrink-0"
                      >
                        <span>{currentCountry.flag || '🇱🇧'}</span>
                        <span className="font-mono text-emerald-400">{currentCountry.dialCode}</span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      </button>

                      <div className="relative flex-1">
                        <input
                          type="tel"
                          value={signupPhone}
                          onChange={e => setSignupPhone(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="مثال: 70123456"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                          dir="ltr"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* SMS Request Button + PIN Input */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <label className="text-slate-300">كود التحقق (SMS OTP)</label>
                      <button
                        type="button"
                        onClick={handleSignupRequestSms}
                        disabled={signupSmsLoading || signupSmsCountdown > 0 || !signupPhone.trim()}
                        className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center gap-1 transition cursor-pointer"
                      >
                        {signupSmsLoading ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>جارٍ طلب الكود...</span>
                          </>
                        ) : signupSmsCountdown > 0 ? (
                          <span>إعادة الإرسال خلال {signupSmsCountdown} ثانية</span>
                        ) : (
                          <>
                            <Send className="w-3 h-3" />
                            <span>طلب كود SMS للتسجيل</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        maxLength={6}
                        value={signupPin}
                        onChange={e => setSignupPin(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="أدخل كود الـ 6 أرقام المستلم عبر الرسالة"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs font-mono tracking-widest placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition text-center"
                        dir="ltr"
                        required
                      />
                    </div>
                  </div>

                  {/* Password Field */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                      <span>كلمة المرور الجديدة</span>
                      <span className="text-[11px] text-slate-400 font-mono">Password (min 6 chars)</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showSignupPassword ? 'text' : 'password'}
                        value={signupPassword}
                        onChange={e => setSignupPassword(e.target.value)}
                        placeholder="تعيين كلمة مرور قوية للحساب"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                        dir="ltr"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword(!showSignupPassword)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-ink transition cursor-pointer"
                      >
                        {showSignupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Optional Nickname & Gender */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300">الاسم المستعار (اختياري)</label>
                      <input
                        type="text"
                        value={signupNickname}
                        onChange={e => setSignupNickname(e.target.value)}
                        placeholder="مثال: StarLive"
                        className="w-full px-3 py-2 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300">الجنس</label>
                      <select
                        value={signupGender}
                        onChange={e => setSignupGender(e.target.value as '1' | '2')}
                        className="w-full px-3 py-2 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs focus:outline-none focus:border-emerald-500 transition cursor-pointer"
                      >
                        <option value="1">ذكر (Male)</option>
                        <option value="2">أنثى (Female)</option>
                      </select>
                    </div>
                  </div>

                  {/* Optional 6-Digit Wallet PIN on Signup */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 flex items-center justify-between">
                      <span>رمز المحفظة 6 أرقام (اختياري — يُنشأ تلقائياً في MariaDB إن تُرك فارغاً)</span>
                      <span className="text-[10px] text-cyan-400 font-mono">Wallet PIN</span>
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={signupWalletCode}
                      onChange={e => setSignupWalletCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="مثال: 482910 (أو اتركه فارغاً للإنشاء التلقائي)"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#0F172A] border border-[#1E293B] text-ink text-xs font-mono tracking-widest placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                      dir="ltr"
                    />
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={signupSubmitting || !signupPhone.trim() || !signupPin.trim() || !signupPassword.trim()}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-[#070B14] font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    {signupSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ تسجيل الحساب في خوادم BIGO LBS...</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" />
                        <span>إنشاء الحساب وتوثيقه فوراً | Create Account</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* ======================================================== */}
              {/* TAB 3: OFFICIAL 1-CLICK APP QR SCAN (NO TOKENS)          */}
              {/* ======================================================== */}
              {loginMethodTab === 'qr' && (
                <div className="space-y-4 text-center">
                  <div className="p-4 rounded-3xl bg-[#0F172A] border border-[#1E293B] flex flex-col items-center space-y-3">
                    <div className="flex items-center justify-between w-full text-xs font-bold px-1">
                      <span className="text-slate-300 flex items-center gap-1.5">
                        <QrCode className="w-4 h-4 text-[#22C7D9]" />
                        <span>مسح الرمز عبر كاميرا تطبيق BIGO</span>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                        {Math.floor(qrCountdownSec / 60)}:{('0' + (qrCountdownSec % 60)).slice(-2)}
                      </span>
                    </div>

                    {/* Viewfinder QR display */}
                    <div
                      onClick={() => { if (!qrLoading) generateOfficialQr(); }}
                      title="اضغط لتوليد أو تحديث الرمز"
                      className="relative p-3.5 bg-white rounded-2xl shadow-2xl border-2 border-[#22C7D9]/80 cursor-pointer transition hover:scale-[1.01]"
                    >
                      {qrLoading ? (
                        <div className="w-52 h-52 flex flex-col items-center justify-center gap-2.5 bg-slate-100 rounded-xl">
                          <RefreshCw className="w-8 h-8 animate-spin text-[#22C7D9]" />
                          <span className="text-xs font-bold text-slate-700">جارٍ توليد رمز QR الرسمي...</span>
                          <span className="text-[10px] text-slate-500">الاتصال المباشر مع سيرفر BIGO LIVE</span>
                        </div>
                      ) : qrChallenge?.qrDataUrl ? (
                        <div className="relative">
                          <img
                            src={qrChallenge.qrDataUrl}
                            alt="Official BIGO QR Code"
                            className="w-52 h-52 object-contain rounded-lg"
                          />
                          {qrCountdownSec <= 5 && qrCountdownSec > 0 && (
                            <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] rounded-lg flex items-center justify-center text-white text-xs font-bold">
                              جارٍ تجديد الرمز تلقائياً...
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="w-52 h-52 flex flex-col items-center justify-center gap-2.5 bg-slate-100 rounded-xl p-4 text-center">
                          <QrCode className="w-10 h-10 text-[#22C7D9]" />
                          <span className="text-xs font-bold text-slate-800">انقر هنا لتوليد رمز الـ QR</span>
                          <span className="text-[10px] text-slate-500">جاهز للمسح عبر كاميرا تطبيق الهاتف</span>
                        </div>
                      )}
                    </div>

                    {/* QR Status Banner */}
                    {qrLoading ? (
                      <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>جارٍ الاتصال بسيرفرات BIGO LIVE وتوليد الرمز...</span>
                      </div>
                    ) : qrChallenge?.qrDataUrl ? (
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 animate-pulse">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        <span>بانتظار المسح من تطبيق BIGO LIVE على هاتفك...</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                        <span>اضغط على المربع الأبيض أعلاه لتوليد الرمز للمسح</span>
                      </div>
                    )}

                    {/* Simple Instructions */}
                    <div className="p-3.5 rounded-2xl bg-[#070B14] border border-[#1E293B] text-right text-xs text-slate-300 space-y-1.5 w-full">
                      <div className="font-bold text-cyan-300 text-center mb-1">
                        طريقة الدخول السريع عبر مسح الرمز بكاميرا التطبيق:
                      </div>
                      <div>1. افتح تطبيق <strong>BIGO LIVE</strong> المفتوح على هاتفك 📱</div>
                      <div>2. ادخل إلى <strong>صفحتي (Me)</strong> واضغط على أيقونة <strong>المسح (Scan)</strong> أعلى الشاشة 📷</div>
                      <div>3. وجّه الكاميرا نحو الشاشة وسيتم تسجيل الدخول فوراً! ⚡</div>
                    </div>

                    {qrSuccessBanner && (
                      <div className="w-full p-3 rounded-2xl bg-emerald-950/40 border border-emerald-500/50 text-emerald-200 text-xs font-bold">
                        {qrSuccessBanner}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={generateOfficialQr}
                      disabled={qrLoading}
                      className="px-4 py-2 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#24324A] text-xs font-bold text-[#22C7D9] flex items-center gap-2 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                      <span>إعادة توليد الرمز (Refresh QR)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* TAB 4: ALL 14 GLOBAL REGIONAL SOCIAL APPS (ZERO TOKENS)  */}
              {/* ======================================================== */}
              {loginMethodTab === 'social' && (
                <div className="space-y-4">
                  {/* Search / Filter for all countries' apps */}
                  <div className="relative flex items-center bg-[#0F172A] rounded-2xl border border-[#1E293B] px-3 py-1.5">
                    <Search className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
                    <input
                      type="text"
                      value={socialSearchQuery}
                      onChange={e => setSocialSearchQuery(e.target.value)}
                      placeholder="ابحث عن المنصة أو الدولة (Google, WhatsApp, Telegram, Snapchat, LINE, VK...)"
                      className="w-full bg-transparent text-xs text-ink placeholder-slate-500 outline-none"
                    />
                    {socialSearchQuery && (
                      <button type="button" onClick={() => setSocialSearchQuery('')} className="text-slate-400 hover:text-ink">
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Grid of all 14 official apps */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto p-1">
                    {filteredSocialProviders.map(p => {
                      const isAct = activeProviderId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActiveProviderId(p.id)}
                          className={`p-3 rounded-2xl border text-right transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                            isAct
                              ? 'bg-[#162033] border-[#22C7D9] shadow-lg shadow-cyan-500/20'
                              : 'bg-[#0F172A] border-[#1E293B] hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-[9px] font-mono text-slate-400">{p.region.split('/')[0]}</span>
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs ${p.iconBg}`}>
                              {p.iconText}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs font-black text-ink">{p.name}</div>
                            <div className="text-[10px] text-slate-400">{p.arabicName}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* ACTIVE PROVIDER HUMAN-FRIENDLY DIALOG (100% REAL APK FLOW) */}
                  <div className="p-4 rounded-3xl bg-[#0F172A] border border-[#1E293B] space-y-4">
                    <div className="flex items-center gap-3 pb-3 border-b border-white/5">
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm shadow ${currentProvider.iconBg}`}>
                        {currentProvider.iconText}
                      </div>
                      <div>
                        <div className="text-sm font-black text-ink flex items-center gap-2">
                          <span>{currentProvider.name}</span>
                          <span className="text-xs text-slate-400 font-normal">({currentProvider.arabicName})</span>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                            {currentProvider.region}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">{currentProvider.description}</p>
                      </div>
                    </div>

                    {/* METHOD 1: 1-CLICK INTERACTIVE OFFICIAL LOGIN (LIKE MOBILE APK) */}
                    <div className="p-4 rounded-2xl bg-gradient-to-r from-[#162033] to-[#0B1020] border border-[#22C7D9]/40 space-y-3 shadow-lg">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-ink flex items-center gap-2">
                          <ExternalLink className="w-4 h-4 text-[#22C7D9]" />
                          <span>تسجيل الدخول الفوري عبر {currentProvider.name} (طريقة التطبيق 100%)</span>
                        </span>
                        <span className="px-2 py-0.5 rounded text-[9px] bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                          1-CLICK OAUTH
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        اضغط لفتح نافذة التوثيق الرسمية المعتمدة لحساب {currentProvider.name} بدون أي مسح QR أو خطوات معقدة.
                      </p>

                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => handleLaunchSocialOAuth(currentProvider.id)}
                          disabled={oauthLoading}
                          className={`w-full py-3 rounded-xl font-black text-xs flex items-center justify-center gap-2.5 cursor-pointer transition shadow-xl ${
                            currentProvider.id === 'google'
                              ? 'bg-white hover:bg-slate-100 text-[#0B1020]'
                              : currentProvider.id === 'facebook'
                              ? 'bg-[#1877F2] hover:bg-[#166FE5] text-white'
                              : currentProvider.id === 'apple' || currentProvider.id === 'twitter' || currentProvider.id === 'x'
                              ? 'bg-black hover:bg-slate-900 text-white border border-white/20'
                              : currentProvider.id === 'vk'
                              ? 'bg-[#0077FF] hover:bg-[#0066DD] text-white'
                              : currentProvider.id === 'line'
                              ? 'bg-[#06C755] hover:bg-[#05B34C] text-white'
                              : currentProvider.id === 'snapchat'
                              ? 'bg-[#FFFC00] hover:bg-[#F0ED00] text-black font-black'
                              : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white'
                          } disabled:opacity-60`}
                        >
                          {oauthLoading ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <ExternalLink className="w-4 h-4" />
                          )}
                          <span>
                            {oauthLoading
                              ? `جاري الاتصال بـ ${currentProvider.name}...`
                              : `فتح نافذة ${currentProvider.name} والدخول الآن (Sign in with ${currentProvider.name})`}
                          </span>
                        </button>

                        <button
                            type="button"
                            onClick={handleCancelOAuth}
                            className={`w-full py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition ${
                              oauthLoading
                                ? 'bg-rose-900/40 hover:bg-rose-900/60 border-rose-700/60 text-rose-300 opacity-100'
                                : 'bg-slate-900/40 border-slate-800 text-slate-600 opacity-40 cursor-not-allowed pointer-events-none'
                            }`}
                            disabled={!oauthLoading}
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>إلغاء المحاولة وإعادة التعيين</span>
                          </button>
                      </div>
                    </div>

                    {/* METHOD 1.5: AUTO-DETECT ACTIVE BROWSER SESSION */}
                    <div className="p-3.5 rounded-2xl bg-[#09121E] border border-emerald-500/30 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                          <Zap className="w-4 h-4 text-emerald-400" />
                          <span>التقاط جلسة {currentProvider.name} المفتوحة تلقائياً (Auto-Detect)</span>
                        </span>
                        <span className="px-2 py-0.5 rounded text-[9px] font-mono bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                          AUTO-DETECT
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        إذا قمت بتسجيل الدخول مسبقاً في المتصفح أو نافذة BIGO الرسمية، اضغط هنا للتحقق والتقاط الجلسة وحفظ الحساب فوراً:
                      </p>
                      <button
                        type="button"
                        onClick={handleAutoDetectSession}
                        disabled={detectingSessionLoading}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer shadow"
                      >
                        {detectingSessionLoading ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>{detectingSessionLoading ? 'جارٍ فحص واكتشاف الجلسات المفتوحة...' : `فحص والتقاط جلسة ${currentProvider.name} الآن`}</span>
                      </button>
                    </div>

                    {/* METHOD 2: DIRECT JAVA LBS PROTOCOL LOGIN (PCS_LoginLbs URI 512257) */}
                    <div className="p-3.5 rounded-2xl bg-[#0B1020] border border-cyan-500/20 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-cyan-300 flex items-center gap-2">
                          <Fingerprint className="w-4 h-4 text-cyan-400" />
                          <span>توثيق {currentProvider.name} عبر بروتوكول BIGO LBS المباشر (Java Native)</span>
                        </span>
                        <span className="px-2 py-0.5 rounded text-[9px] font-mono bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30">
                          URI 512257
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200/90 leading-relaxed space-y-1.5">
                        <div className="font-bold flex items-center gap-1.5 text-amber-300">
                          <span>💡 أضمن وأسرع طريقة لربط أي حساب سوشيال (Google, Facebook, X...):</span>
                        </div>
                        <div>1. افتح موقع <a href="https://www.bigo.tv" target="_blank" rel="noreferrer" className="underline text-amber-400 font-bold hover:text-amber-300">bigo.tv</a> في متصفحك وسجّل الدخول بحسابك.</div>
                        <div>2. اضغط <code className="bg-black/50 px-1 py-0.5 rounded text-amber-300 font-mono">F12</code> ثم اكتب في الـ Console: <code className="bg-black/50 px-1 py-0.5 rounded text-amber-300 font-mono">copy(document.cookie)</code></div>
                        <div>3. اضغط الزر الأخضر أدناه للصق والتوثيق الفوري بنسبة 100%!</div>
                      </div>
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={socialTokenInput}
                          onChange={e => setSocialTokenInput(e.target.value)}
                          placeholder={`أدخل ID Token أو Access Token أو الكوكيز لحساب ${currentProvider.name}...`}
                          className="w-full px-3 py-2 rounded-xl bg-[#070B14] border border-[#1E293B] text-xs text-ink placeholder-slate-500 outline-none focus:border-cyan-400 font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleDirectSocialLogin}
                          disabled={directTokenLoading}
                          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer shadow"
                        >
                          {directTokenLoading ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <LogIn className="w-4 h-4" />
                          )}
                          <span>{directTokenLoading ? 'جاري التوثيق مع BIGO LBS...' : `إرسال التوكن إلى BIGO LBS (Java Native)`}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePasteAndVerify}
                          disabled={directTokenLoading}
                          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer shadow border border-emerald-400/30"
                        >
                          <Clipboard className="w-4 h-4" />
                          <span>📋 لصق الكوكيز من الحافظة والتوثيق فوراً (Paste & Verify)</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Switch to existing accounts for this provider if available */}
                    {(liveAccounts || []).filter((a: any) => a.authType === 'GOOGLE_OAUTH' && currentProvider.id === 'google').length > 0 && (
                      <div className="p-3 rounded-2xl bg-cyan-950/20 border border-cyan-500/30 space-y-2">
                        <div className="text-[11px] font-bold text-cyan-300">جلسات Google الموثقة مسبقاً (جاهزة بنقرة واحدة):</div>
                        {(liveAccounts || []).filter((a: any) => a.authType === 'GOOGLE_OAUTH').map((acc: any) => (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => handleSelectGoogleAccount(acc.id)}
                            className="w-full p-2.5 rounded-xl bg-[#070B14] hover:bg-[#162033] border border-cyan-500/30 text-right text-xs flex items-center justify-between transition cursor-pointer"
                          >
                            <span className="font-bold text-ink">{acc.displayName || acc.id}</span>
                            <span className="font-mono text-[10px] text-cyan-400">UID: {acc.bigoId || 'موثق'}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* FEEDBACK STATUS BANNER */}
                    {socialLoginFeedback && (
                      <div className={`p-3 rounded-2xl text-xs flex items-center gap-2.5 ${
                        socialLoginFeedback.type === 'success'
                          ? 'bg-emerald-950/60 border border-emerald-500/50 text-emerald-300'
                          : socialLoginFeedback.type === 'idle'
                          ? 'bg-cyan-950/60 border border-cyan-500/50 text-cyan-300'
                          : 'bg-red-950/60 border border-red-500/50 text-red-300'
                      }`}>
                        {socialLoginFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                        ) : socialLoginFeedback.type === 'idle' ? (
                          <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-cyan-400" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                        )}
                        <span className="leading-relaxed">{socialLoginFeedback.message}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* TAB 5: ACTIVE ACCOUNTS DRAWER                            */}
              {/* ======================================================== */}
              {loginMethodTab === 'vault' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-ink flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#22C7D9]" />
                      <span>الحسابات المؤكدة للجلسة الحالية ({validAccounts.length})</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setLoginMethodTab('phone')}
                      className="text-xs font-bold text-cyan-300 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ تسجيل حساب جديد</span>
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-700 p-4">
                    <h4 className="text-sm font-semibold">الحسابات المحفوظة ({storedAccounts.length.toLocaleString()})</h4>
                    <p className="mt-1 text-xs text-slate-400">بيانات مخزّنة للعرض فقط. وجود الحساب هنا لا يؤكد أن جلسته متصلة.</p>
                    {storedAccounts.length > 0 && (
                      <>
                        <ul className="mt-2 divide-y divide-slate-800 text-xs">
                          {storedAccounts.slice(currentStoredPage * pageSize, (currentStoredPage + 1) * pageSize).map(acc => (
                            <li key={acc.id} className="py-1.5">{acc.displayName || acc.nickname || acc.id}</li>
                          ))}
                        </ul>
                        <div className="mt-3 flex items-center gap-3 text-xs">
                          <button type="button" disabled={currentStoredPage === 0} onClick={() => setStoredPage(currentStoredPage - 1)}>السابق</button>
                          <span>{currentStoredPage + 1} / {maxStoredPage + 1}</span>
                          <button type="button" disabled={currentStoredPage === maxStoredPage} onClick={() => setStoredPage(currentStoredPage + 1)}>التالي</button>
                        </div>
                      </>
                    )}
                  </div>

                  {validAccounts.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 bg-[#0F172A] rounded-3xl border border-[#1E293B]">
                      لا توجد جلسات مؤكدة حالياً. الحسابات المحفوظة معروضة أدناه.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {validAccounts.map(acc => {
                        const isSelected = selectedAccountId === acc.id;
                        return (
                          <div
                            key={acc.id}
                            className={`p-4 rounded-3xl border transition space-y-3 ${
                              isSelected
                                ? 'bg-[#162033] border-[#22C7D9] shadow-xl shadow-cyan-500/10'
                                : 'bg-[#0F172A] border-[#1E293B] hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                <div className="relative">
                                  <img
                                    src={acc.serverVerifiedAvatar || acc.avatar || '/logo.png'}
                                    alt="Avatar"
                                    className="w-11 h-11 rounded-2xl object-cover bg-slate-800 border border-white/10"
                                  />
                                  <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[#0B1020]" />
                                </div>
                                <div>
                                  <div className="text-xs font-black text-ink flex items-center gap-2">
                                    <span>{acc.serverVerifiedNickname || acc.displayName || acc.id}</span>
                                    {isSelected && (
                                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                        الحساب النشط
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400">
                                    UID: <span className="text-cyan-300">{acc.serverVerifiedBigoId || acc.claimedBigoId || acc.id}</span>
                                    {(acc.userSuppliedPhone || acc.phoneNumberMasked) && (
                                      <span className="ml-2 text-slate-500">• {acc.userSuppliedPhone || acc.phoneNumberMasked}</span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                                    <span>PWD: <span className="text-amber-300 font-bold">hidden (Profile &amp; Passwords)</span></span>
                                    <span>PIN: <span className="text-indigo-300 font-bold tracking-wider">{(acc as any).walletCode || '—'}</span></span>
                                  </div>
                                </div>
                              </div>

                              {/* Live Balance Pills */}
                              <div className="flex items-center gap-2">
                                <div className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold font-mono flex items-center gap-1">
                                  <Coins className="w-3 h-3 text-amber-400" />
                                  <span>{formatBeansDisplay(getAccountBeans(acc))}</span>
                                </div>
                                <div className="px-2.5 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[11px] font-bold font-mono flex items-center gap-1">
                                  <Gem className="w-3 h-3 text-cyan-400" />
                                  <span>{formatDiamondsDisplay(getAccountDiamonds(acc))}</span>
                                </div>
                              </div>
                            </div>

                            {/* Actions & Linkd status */}
                            <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs">
                              <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                <span>Mobile Linkd Authenticated</span>
                              </span>

                              <div className="flex items-center gap-2">
                                {!isSelected && (
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchActiveAccount(acc.id)}
                                    className="px-3 py-1.5 rounded-xl bg-[#22C7D9]/20 hover:bg-[#22C7D9]/30 text-[#22C7D9] border border-[#22C7D9]/40 text-xs font-bold transition cursor-pointer"
                                  >
                                    تبديل للحساب
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleSignOutAccount(acc.id)}
                                  className="p-1.5 rounded-xl text-slate-500 hover:text-amber-400 hover:bg-amber-500/10 transition cursor-pointer"
                                  title="تسجيل خروج (Sign Out)"
                                >
                                  <LogOut className="w-4 h-4" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`هل أنت متأكد من حذف هذا الحساب نهائياً (${acc.serverVerifiedBigoId || acc.claimedBigoId || acc.id}) من المنصة؟\n\nسيتم إغلاق الجلسة وإزالة بيانات الاعتماد المخزنة نهائياً.`)) {
                                      handleRemoveAccount(acc.id);
                                    }
                                  }}
                                  className="p-1.5 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                  title="حذف الحساب نهائياً من المنصة (Delete Account Permanently)"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

            </div>

            {/* Mobile Bottom Home Bar */}
            <div className="pb-3 pt-1 flex justify-center">
              <div className="w-32 h-1 rounded-full bg-white/20" />
            </div>

          </div>
        </div>

      </div>

      {/* SEARCHABLE COUNTRY SELECTOR MODAL (ALL 198 COUNTRIES) */}
      {isCountryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md max-h-[85vh] rounded-[32px] bg-[#0B1020] border border-[#1E293B] shadow-2xl flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[#1E293B] flex items-center justify-between">
              <h3 className="text-sm font-black text-ink flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#22C7D9]" />
                <span>اختر الدولة / Select Country</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCountryModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-ink hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#1E293B]">
              <div className="relative flex items-center bg-[#070B14] rounded-2xl border border-[#1E293B] px-3 py-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={countrySearchQuery}
                  onChange={e => setCountrySearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو الرمز (+961, Lebanon...)"
                  className="w-full bg-transparent px-2 text-xs text-ink placeholder-slate-500 outline-none"
                  autoFocus
                />
                {countrySearchQuery && (
                  <button type="button" onClick={() => setCountrySearchQuery('')} className="text-slate-400 hover:text-ink">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {!countrySearchQuery && (
                <div className="mb-3">
                  <div className="text-[10px] uppercase font-bold text-slate-400 px-3 py-1">
                    الدول الشائعة (Popular MENA)
                  </div>
                  <div className="space-y-1">
                    {popularCountries.map(c => (
                      <button
                        key={c.iso2}
                        type="button"
                        onClick={() => {
                          setSelectedIso(c.iso2);
                          setCountryCode(c.dialCode);
                          setIsCountryModalOpen(false);
                          setCountrySearchQuery('');
                        }}
                        className={`w-full p-2.5 rounded-2xl flex items-center justify-between text-xs transition cursor-pointer ${
                          selectedIso === c.iso2 ? 'bg-[#22C7D9]/20 text-[#22C7D9] font-bold' : 'hover:bg-[#162033] text-slate-200'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <span className="text-lg">{c.flag}</span>
                          <span>{c.name}</span>
                        </span>
                        <span className="font-mono text-cyan-300 font-bold">+{c.dialCode}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[10px] uppercase font-bold text-slate-400 px-3 py-1">
                جميع الدول ({filteredCountries.length})
              </div>

              {filteredCountries.map(c => (
                <button
                  key={c.iso2}
                  type="button"
                  onClick={() => {
                    setSelectedIso(c.iso2);
                    setCountryCode(c.dialCode);
                    setIsCountryModalOpen(false);
                    setCountrySearchQuery('');
                  }}
                  className={`w-full p-2.5 rounded-2xl flex items-center justify-between text-xs transition cursor-pointer ${
                    selectedIso === c.iso2 ? 'bg-[#22C7D9]/20 text-[#22C7D9] font-bold' : 'hover:bg-[#162033] text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="text-lg">{c.flag}</span>
                    <span>{c.name}</span>
                  </span>
                  <span className="font-mono text-cyan-300 font-bold">+{c.dialCode}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TRUTHFUL GOOGLE / SOCIAL APK AUTHENTICATION GUIDE MODAL */}
      {isGoogleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-[28px] bg-[#162033] border border-slate-700/80 shadow-2xl overflow-hidden p-6 text-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/70">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center shadow">
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.88c2.27-2.09 3.665-5.17 3.665-9.14z"/>
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.04c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.13C3.26 21.36 7.33 24 12 24z"/>
                    <path fill="#FBBC05" d="M5.28 14.28c-.25-.72-.38-1.49-.38-2.28s.13-1.56.38-2.28V6.59H1.26C.46 8.19 0 9.99 0 12s.46 3.81 1.26 5.41l4.02-3.13z"/>
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.26 6.59l4.02 3.13c.95-2.83 3.6-4.97 6.72-4.97z"/>
                  </svg>
                </div>
                <div>
                  <div className="text-sm font-black text-ink">توثيق حساب Google في BIGO LIVE</div>
                  <div className="text-[11px] text-slate-400">APK Native Architecture (sg.bigo.live.ssc / type 145)</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGoogleModalOpen(false)}
                className="text-slate-400 hover:text-ink p-1 rounded-full hover:bg-slate-700/50 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/20 space-y-2.5">
              <div className="text-xs font-bold text-ink flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>تسجيل الدخول الفوري بحساب Google (طريقة التطبيق 100%)</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                اضغط لاختيار حساب Google الخاص بك عبر نافذة التوثيق الرسمية وربطه مباشرة مع حساب BIGO LIVE الخاص بك.
              </p>
              <button
                type="button"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  handleLaunchSocialOAuth('google');
                }}
                className="w-full py-3 rounded-xl bg-white hover:bg-slate-100 text-[#0B1020] font-black text-xs flex items-center justify-center gap-2.5 cursor-pointer transition shadow-lg"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.88c2.27-2.09 3.665-5.17 3.665-9.14z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.04c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.13C3.26 21.36 7.33 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.28 14.28c-.25-.72-.38-1.49-.38-2.28s.13-1.56.38-2.28V6.59H1.26C.46 8.19 0 9.99 0 12s.46 3.81 1.26 5.41l4.02-3.13z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.26 6.59l4.02 3.13c.95-2.83 3.6-4.97 6.72-4.97z"/>
                </svg>
                <span>فتح نافذة Google واختيار الحساب الآن (Sign in with Google)</span>
              </button>
            </div>

            {/* Quick Switch to existing Google/LBS accounts */}
            {(liveAccounts || []).filter((a: any) => a.authType === 'GOOGLE_OAUTH' || a.id.startsWith('google_')).length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-400">حسابات Google المسجلة مسبقاً:</div>
                {(liveAccounts || []).filter((a: any) => a.authType === 'GOOGLE_OAUTH' || a.id.startsWith('google_')).map((acc: any) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleSelectGoogleAccount(acc.id)}
                    className="w-full p-2.5 rounded-xl bg-[#0F172A] hover:bg-[#162033] border border-[#1E293B] text-right text-xs flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="font-bold text-ink">{acc.displayName || acc.id}</span>
                    <span className="font-mono text-[10px] text-cyan-400">UID: {acc.bigoId || 'موثق'}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-700/50">
              <button
                type="button"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  switchLoginTab('phone');
                }}
                className="w-full py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>أو الدخول برقم الهاتف / البريد وكلمة المرور</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthLoginSection;
