import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HeartHandshake,
  KeyRound,
  Lock,
  Mail,
  UserCheck,
  X,
} from 'lucide-react';
import { UserRole } from '../types/care';

export type AuthModalMode = 'login' | 'register' | 'reset';

interface AuthModalProps {
  initialMode?: AuthModalMode;
  onClose: () => void;
  onLoginEmail: (email: string, password: string) => Promise<void>;
  onRegisterEmail: (input: {
    email: string;
    password: string;
    displayName: string;
    role: UserRole;
    inviteCode?: string;
    relationship?: string;
  }) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
}

export function AuthModal({
  initialMode = 'login',
  onClose,
  onLoginEmail,
  onRegisterEmail,
  onResetPassword,
  onGoogleSignIn,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [role, setRole] = useState<UserRole>('parent');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [relationship, setRelationship] = useState('Family Caregiver');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const switchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await onLoginEmail(email, password);
        onClose();
      } else if (mode === 'register') {
        if (!displayName.trim()) {
          setErrorMsg('Please enter your full name.');
          return;
        }
        if (password.length < 8) {
          setErrorMsg('Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('Passwords do not match.');
          return;
        }
        await onRegisterEmail({
          email,
          password,
          displayName,
          role,
          inviteCode: inviteCode.trim() || undefined,
          relationship:
            role === 'caregiver'
              ? relationship.trim() || 'Family Caregiver'
              : 'Parent',
        });
        onClose();
      } else {
        await onResetPassword(email);
        setInfoMsg(`Password reset instructions sent to ${email.trim()}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl p-5 sm:p-7 space-y-5 my-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="auth-modal-title" className="text-xl sm:text-2xl font-bold text-slate-900">
              {mode === 'login'
                ? 'Sign In to Tablet Time'
                : mode === 'register'
                ? 'Create Family Account'
                : 'Reset Password'}
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              {mode === 'login'
                ? 'Sign in with your Gmail or email and password, or continue with Google.'
                : mode === 'register'
                ? 'Create an account with Gmail & Password (or Google below) and choose Parent or Caregiver.'
                : 'Enter your Gmail or email address to receive a password reset link.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label="Close authentication modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        {mode !== 'reset' && (
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-sm text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Account Type *
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRole('parent')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      role === 'parent'
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <UserCheck className="w-5 h-5 text-emerald-700 mb-1" />
                    <p className="text-sm font-bold text-slate-900">Parent</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Manage own medicines, confirm doses, and approve caregivers.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRole('caregiver')}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      role === 'caregiver'
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <HeartHandshake className="w-5 h-5 text-blue-700 mb-1" />
                    <p className="text-sm font-bold text-slate-900">Caregiver / Family</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Connect to parents with an invite code and monitor daily care.
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Gmail or Email Address *
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@gmail.com"
                className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Password *
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : undefined}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className={role === 'parent' ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Family Invite Code (Optional)
                </label>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="TT-AB12CD"
                    className="w-full min-h-[40px] pl-8 pr-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular"
                  />
                </div>
              </div>
              {role === 'caregiver' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Your Relationship
                  </label>
                  <input
                    type="text"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                    placeholder="Daughter / Son / Spouse"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
              ? 'Create Account'
              : 'Send Reset Link'}
          </button>
        </form>

        {mode === 'reset' ? (
          <div className="text-center">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              Back to Sign In
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative flex items-center justify-center">
              <span className="border-t border-slate-200 w-full" />
              <span className="bg-white px-2.5 text-xs text-slate-500 whitespace-nowrap">
                or continue with
              </span>
              <span className="border-t border-slate-200 w-full" />
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogle}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 cursor-pointer"
            >
              Continue with Google
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
