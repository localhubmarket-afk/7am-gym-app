import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabaseClient';
import { isPlaceholderIdentityEmail } from '../utils/cloudDatabaseSync';
import {
  AUTH_EMAIL_DIVIDER_LABEL,
  CONTINUE_AS_GUEST_BUTTON_LABEL,
  CONTINUE_WITH_GOOGLE_LABEL,
  MAGIC_LINK_SECONDARY_LABEL,
  PLEASE_LOG_IN_HEADING,
  PLEASE_LOG_IN_SUBTITLE,
  acceptGuestMode,
  extractOAuthCallbackError,
  resolveAuthenticatedDisplayName,
  triggerRealGoogleOAuth,
  type DisplayNameProfileLike,
  type DisplayNameSessionUserLike,
  type SupabaseGoogleOAuthClientLike
} from '../utils/loginGateAndAuthFlow';
import {
  checkPlatformBiometricPasskeyAvailability,
  hasRegisteredPasskeyForEmail,
  registerBiometricPasskey,
  sendSupabaseMagicLink,
  verifySupabaseMagicLinkOtp,
  type SupabasePasswordlessClientLike
} from '../utils/passwordlessAuth';
import { resolveDisplayUsername } from '../utils/wizardValidation';

export type AuthMode = 'login' | 'signup';
export type OAuthProvider = 'google';

export interface EmailPasswordCredentials {
  mode: AuthMode;
  firstName: string;
  email: string;
  password: string;
}

export interface PasswordlessAuthPayload {
  method: 'magic_link' | 'webauthn_passkey';
  email: string;
  displayName: string;
  userId?: string | null;
  credentialId?: string | null;
}

export interface AccountLoginModalProps {
  isOpen: boolean;
  isAuthenticated?: boolean;
  activeUser?: DisplayNameSessionUserLike | null;
  activeProfile?: DisplayNameProfileLike | null;
  onClose?: () => void;
  onEmailPasswordLogin: (credentials: EmailPasswordCredentials) => Promise<void> | void;
  onOAuthLogin?: (provider: OAuthProvider) => Promise<void> | void;
  onPasswordlessLogin?: (payload: PasswordlessAuthPayload) => Promise<void> | void;
  onContinueAsGuest?: () => void;
  onSaveDisplayName?: (displayName: string) => Promise<void> | void;
  onLogout?: () => Promise<void> | void;
  supabaseClient?: (SupabasePasswordlessClientLike & SupabaseGoogleOAuthClientLike) | null;
  initialEmail?: string;
  initialDisplayName?: string;
}

export function getHeaderProfileDisplayName(
  profile: {
    displayName?: string | null;
    given_name?: string | null;
    full_name?: string | null;
    name?: string | null;
    email?: string | null;
    authProvider?: string | null;
  } | null | undefined,
  sessionUser?: DisplayNameSessionUserLike | null
): string {
  if (sessionUser) {
    return resolveAuthenticatedDisplayName({ profile, user: sessionUser });
  }
  return resolveDisplayUsername(profile);
}

export const AccountLoginModal: React.FC<AccountLoginModalProps> = ({
  isOpen,
  isAuthenticated = false,
  activeUser = null,
  activeProfile = null,
  onClose,
  onEmailPasswordLogin,
  onOAuthLogin,
  onPasswordlessLogin,
  onContinueAsGuest,
  onSaveDisplayName,
  onLogout,
  supabaseClient,
  initialEmail = '',
  initialDisplayName = ''
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string>('');
  const [otpCode, setOtpCode] = useState<string>('');
  const [passwordlessStatus, setPasswordlessStatus] = useState<string>('');
  const [passwordlessError, setPasswordlessError] = useState<string>('');
  const [isSendingMagicLink, setIsSendingMagicLink] = useState<boolean>(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState<boolean>(false);

  // Authenticated Account Tab controls (Display Name + FaceID / Fingerprint Passkey)
  const resolvedAccountName = resolveAuthenticatedDisplayName({
    profile: activeProfile,
    user: activeUser
  });
  const [displayNameDraft, setDisplayNameDraft] = useState<string>(
    initialDisplayName || activeProfile?.displayName || ''
  );
  const [displayNameStatus, setDisplayNameStatus] = useState<string>('');
  const [isSavingDisplayName, setIsSavingDisplayName] = useState<boolean>(false);
  const [isRunningPasskey, setIsRunningPasskey] = useState<boolean>(false);
  const [passkeySupported, setPasskeySupported] = useState<boolean>(true);
  const activeEmail = String(activeUser?.email || activeProfile?.email || initialEmail)
    .trim()
    .toLowerCase();
  const [hasSavedPasskey, setHasSavedPasskey] = useState<boolean>(() =>
    hasRegisteredPasskeyForEmail(activeEmail)
  );

  useEffect(() => {
    let active = true;
    void checkPlatformBiometricPasskeyAvailability().then((supported) => {
      if (active) setPasskeySupported(supported);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setHasSavedPasskey(hasRegisteredPasskeyForEmail(activeEmail));
  }, [activeEmail]);

  useEffect(() => {
    if (activeProfile?.displayName !== undefined && activeProfile?.displayName !== null) {
      setDisplayNameDraft(activeProfile.displayName);
    }
  }, [activeProfile?.displayName]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location) {
      const oauthErr = extractOAuthCallbackError(window.location);
      if (oauthErr) {
        setErrorMessage(oauthErr);
      }
    }
  }, []);

  if (!isOpen) return null;

  const effectiveSupabaseClient =
    supabaseClient !== undefined
      ? supabaseClient
      : (getSupabaseClient() as unknown as
          | (SupabasePasswordlessClientLike & SupabaseGoogleOAuthClientLike)
          | null);

  async function handleGoogleSignIn() {
    setErrorMessage('');
    setPasswordlessError('');
    setPasswordlessStatus('');
    setIsSubmitting(true);
    try {
      const redirectOrigin =
        typeof window !== 'undefined' && window.location?.origin
          ? String(window.location.origin).split('#')[0]
          : undefined;
      if (
        effectiveSupabaseClient?.auth &&
        typeof effectiveSupabaseClient.auth.signInWithOAuth === 'function'
      ) {
        const res = await triggerRealGoogleOAuth({
          supabaseClient: effectiveSupabaseClient,
          redirectTo: redirectOrigin
        });
        if (!res.ok) {
          setErrorMessage(
            res.error || 'Unable to start Google Sign-In. Please try again.'
          );
          return;
        }
        if (onOAuthLogin) {
          await onOAuthLogin('google');
        }
        return;
      }
      if (onOAuthLogin) {
        await onOAuthLogin('google');
        return;
      }
      setErrorMessage(
        'Google Sign-In is unavailable because Supabase Auth is not configured.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to complete Google Sign-In.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSendMagicLink() {
    setPasswordlessError('');
    setPasswordlessStatus('');
    setErrorMessage('');
    setIsSendingMagicLink(true);
    try {
      const res = await sendSupabaseMagicLink({
        email,
        displayName: '',
        shouldCreateUser: true,
        supabaseClient: effectiveSupabaseClient
      });
      if (!res.ok) {
        setPasswordlessError(res.message);
        return;
      }
      setMagicLinkSentTo(res.email);
      setPasswordlessStatus(res.message);
    } finally {
      setIsSendingMagicLink(false);
    }
  }

  async function handleVerifyMagicLinkOtp() {
    setPasswordlessError('');
    setPasswordlessStatus('');
    setIsVerifyingOtp(true);
    try {
      const res = await verifySupabaseMagicLinkOtp({
        email: magicLinkSentTo || email,
        token: otpCode,
        displayName: '',
        supabaseClient: effectiveSupabaseClient
      });
      if (!res.ok) {
        setPasswordlessError(res.message);
        return;
      }
      if (onPasswordlessLogin) {
        await onPasswordlessLogin({
          method: 'magic_link',
          email: res.email,
          displayName: res.displayName || 'Account',
          userId: res.userId
        });
      }
    } finally {
      setIsVerifyingOtp(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage('');
    setPasswordlessError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || isPlaceholderIdentityEmail(cleanEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (!password || password.length < 6) {
      setErrorMessage('Please enter a password with at least 6 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onEmailPasswordLogin({
        mode,
        firstName: '',
        email: cleanEmail,
        password
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleContinueAsGuest() {
    acceptGuestMode();
    onContinueAsGuest?.();
  }

  async function handleSaveAccountDisplayName(e: React.FormEvent) {
    e.preventDefault();
    setDisplayNameStatus('');
    const cleaned = displayNameDraft.trim().replace(/\s+/g, ' ');
    if (cleaned.includes('@')) {
      setDisplayNameStatus('Please enter a display name rather than an email address.');
      return;
    }
    setIsSavingDisplayName(true);
    try {
      await onSaveDisplayName?.(cleaned);
      setDisplayNameStatus('Display name saved and synced across your devices.');
    } catch (err) {
      setDisplayNameStatus(
        err instanceof Error ? err.message : 'Unable to save display name.'
      );
    } finally {
      setIsSavingDisplayName(false);
    }
  }

  async function handlePasskeySetup() {
    if (!activeEmail) return;
    setPasswordlessError('');
    setPasswordlessStatus('');
    setIsRunningPasskey(true);
    try {
      const res = await registerBiometricPasskey({
        email: activeEmail,
        displayName: resolvedAccountName,
        supabaseClient: effectiveSupabaseClient
      });
      if (!res.ok) {
        setPasswordlessError(res.message);
        return;
      }
      setHasSavedPasskey(true);
      setPasswordlessStatus(res.message);
    } finally {
      setIsRunningPasskey(false);
    }
  }

  // VIEW 1: Authenticated Account Tab (Editable Display Name + FaceID/Fingerprint Setup + Log Out)
  if (isAuthenticated) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-active-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
      >
        <div className="auth-modal-shell flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
            <div className="min-w-0">
              <h2 id="account-active-title" className="text-base font-extrabold text-white">
                Account &amp; Sync
              </h2>
              <p className="text-xs text-slate-300 truncate">{activeEmail}</p>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close account modal"
                className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-slate-800 px-3 py-2 text-xs font-extrabold text-white hover:bg-slate-700"
              >
                Close
              </button>
            )}
          </div>

          <div
            data-testid="auth-modal-scroll-body"
            className="flex max-h-[80vh] flex-col gap-3 overflow-y-auto px-4 py-4"
          >
            <form onSubmit={handleSaveAccountDisplayName} className="space-y-2 rounded-xl border border-slate-700 bg-slate-950 p-3">
              <label
                htmlFor="react-account-display-name"
                className="block text-xs font-extrabold text-slate-100"
              >
                Display Name
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="react-account-display-name"
                  data-testid="account-display-name-input"
                  type="text"
                  maxLength={40}
                  autoComplete="off"
                  value={displayNameDraft}
                  onChange={(e) => setDisplayNameDraft(e.target.value)}
                  placeholder={resolvedAccountName}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSavingDisplayName}
                  data-testid="save-display-name-btn"
                  className="min-h-[44px] min-w-[76px] rounded-xl bg-green-700 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-green-800 disabled:opacity-60"
                >
                  {isSavingDisplayName ? 'Saving...' : 'Save'}
                </button>
              </div>
              {displayNameStatus && (
                <p role="status" aria-live="polite" className="text-xs font-semibold text-emerald-300">
                  {displayNameStatus}
                </p>
              )}
            </form>

            {passkeySupported && (
              <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-950 p-3">
                <button
                  type="button"
                  disabled={isRunningPasskey}
                  data-testid="setup-passkey-btn"
                  onClick={() => void handlePasskeySetup()}
                  className="min-h-[44px] min-w-[44px] w-full rounded-xl border border-indigo-400/70 bg-indigo-950/70 px-3 py-2.5 text-xs font-extrabold text-indigo-100 transition hover:bg-indigo-900/80"
                >
                  {hasSavedPasskey ? 'Add Another Passkey' : 'Set Up FaceID / Fingerprint'}
                </button>
                {passwordlessStatus && (
                  <p role="status" aria-live="polite" className="text-xs font-semibold text-emerald-300">
                    {passwordlessStatus}
                  </p>
                )}
                {passwordlessError && (
                  <p role="alert" aria-live="polite" className="text-xs font-semibold text-rose-300">
                    {passwordlessError}
                  </p>
                )}
              </div>
            )}

            {onLogout && (
              <button
                type="button"
                onClick={() => void onLogout()}
                className="min-h-[44px] min-w-[44px] w-full rounded-xl border border-slate-600 bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-slate-700"
              >
                Log Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // VIEW 2: Full-Screen "Please Log In" Gate (No top-right X button, zero background data leak)
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-login-title"
      data-login-gate="blocking"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 p-4"
    >
      <div className="auth-modal-shell flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="shrink-0 border-b border-slate-800 px-5 py-4 text-center">
          <h1 id="account-login-title" className="text-lg font-extrabold leading-tight text-white">
            {PLEASE_LOG_IN_HEADING}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-200">
            {PLEASE_LOG_IN_SUBTITLE}
          </p>
        </div>

        <div
          data-testid="auth-modal-scroll-body"
          className="flex max-h-[80vh] flex-col gap-3 overflow-y-auto px-5 py-4"
        >
          {/* Primary Button: Real Google OAuth */}
          <button
            type="button"
            disabled={isSubmitting}
            data-testid="google-oauth-btn"
            onClick={() => void handleGoogleSignIn()}
            className="flex min-h-[48px] min-w-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow transition hover:bg-slate-100 disabled:opacity-60"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z" />
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z" />
              <path fill="#FBBC05" d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.2-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.9z" />
              <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.9C3.5 21.4 7.4 24 12 24z" />
            </svg>
            <span>{CONTINUE_WITH_GOOGLE_LABEL}</span>
          </button>

          {/* Divider */}
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-300">
            <div className="h-px flex-1 bg-slate-800" />
            <span>{AUTH_EMAIL_DIVIDER_LABEL}</span>
            <div className="h-px flex-1 bg-slate-800" />
          </div>

          {/* Single Email + Password Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5" noValidate>
            <div>
              <label htmlFor="react-login-email" className="mb-1 block text-xs font-bold text-slate-100">
                Email
              </label>
              <input
                id="react-login-email"
                type="email"
                inputMode="email"
                autoComplete="email webauthn"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="min-h-[44px] w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-semibold text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            <div>
              <label htmlFor="react-login-password" className="mb-1 block text-xs font-bold text-slate-100">
                Password
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="react-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-semibold text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="min-h-[44px] min-w-[60px] shrink-0 rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-extrabold text-sky-200 transition hover:bg-slate-700 hover:text-white"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p
                role="alert"
                aria-live="polite"
                className="rounded-xl border border-rose-400/50 bg-rose-950/70 px-3 py-2 text-xs font-bold text-rose-100"
              >
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[48px] min-w-[48px] w-full rounded-xl border border-green-500 bg-green-700 px-4 py-2.5 text-sm font-extrabold text-white shadow transition hover:bg-green-800 disabled:opacity-60"
            >
              {isSubmitting ? 'Signing In...' : mode === 'signup' ? 'Sign Up' : 'Log In'}
            </button>
          </form>

          {magicLinkSentTo && (
            <div className="space-y-1.5 rounded-xl border border-emerald-500/40 bg-slate-950 p-2.5">
              <label htmlFor="react-magic-link-otp" className="block text-xs font-bold text-emerald-200">
                Enter 6-digit code sent to {magicLinkSentTo}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="react-magic-link-otp"
                  data-testid="magic-link-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-600 bg-slate-900 px-3 py-1.5 text-sm font-extrabold tracking-widest text-white"
                />
                <button
                  type="button"
                  disabled={isVerifyingOtp}
                  data-testid="verify-magic-link-otp-btn"
                  onClick={() => void handleVerifyMagicLinkOtp()}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-sky-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-sky-300"
                >
                  {isVerifyingOtp ? 'Checking...' : 'Verify'}
                </button>
              </div>
            </div>
          )}

          {passwordlessStatus && (
            <p
              role="status"
              aria-live="polite"
              data-testid="passwordless-status-msg"
              className="rounded-xl border border-green-400/50 bg-green-100 px-3 py-2 text-xs font-bold text-gray-900"
            >
              {passwordlessStatus}
            </p>
          )}

          {passwordlessError && (
            <p
              role="alert"
              aria-live="polite"
              data-testid="passwordless-error-msg"
              className="rounded-xl border border-rose-400/50 bg-rose-950/70 px-3 py-2 text-xs font-bold text-rose-100"
            >
              {passwordlessError}
            </p>
          )}

          {/* Secondary Links Below Form */}
          <div className="flex flex-col gap-1 pt-1 border-t border-slate-800/90">
            <button
              type="button"
              disabled={isSendingMagicLink || isSubmitting}
              data-testid="send-magic-link-btn"
              onClick={() => void handleSendMagicLink()}
              className="min-h-[44px] min-w-[44px] w-full rounded-xl px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-slate-800/80 hover:text-sky-200"
            >
              {isSendingMagicLink ? 'Sending sign-in link...' : MAGIC_LINK_SECONDARY_LABEL}
            </button>

            <button
              type="button"
              data-testid="auth-mode-toggle-btn"
              onClick={() => setMode((prev) => (prev === 'login' ? 'signup' : 'login'))}
              className="min-h-[44px] min-w-[44px] w-full rounded-xl px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
            >
              {mode === 'login'
                ? "Don't have an account? Sign Up"
                : 'Already have an account? Log In'}
            </button>

            <button
              type="button"
              data-testid="continue-as-guest-login-btn"
              onClick={handleContinueAsGuest}
              className="min-h-[44px] min-w-[44px] w-full rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white"
            >
              {CONTINUE_AS_GUEST_BUTTON_LABEL}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
