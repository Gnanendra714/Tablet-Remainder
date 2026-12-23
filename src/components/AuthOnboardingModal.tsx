import { useState } from 'react';
import { HeartHandshake, UserCheck } from 'lucide-react';
import { UserRole } from '../types/care';

interface AuthOnboardingModalProps {
  defaultName: string;
  onComplete: (role: UserRole, displayName: string, inviteCode?: string) => Promise<void>;
}

export function AuthOnboardingModal({
  defaultName,
  onComplete,
}: AuthOnboardingModalProps) {
  const [role, setRole] = useState<UserRole>('caregiver');
  const [displayName, setDisplayName] = useState(defaultName);
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onComplete(role, displayName, inviteCode.trim() || undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-6"
      >
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Welcome to Tablet Time
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Select how you will use this account so we can apply the right permissions.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setRole('caregiver')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              role === 'caregiver'
                ? 'border-blue-600 bg-blue-50/70'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <HeartHandshake className="w-6 h-6 text-blue-700 mb-2" />
            <p className="font-bold text-slate-900">Family Caregiver</p>
            <p className="text-xs text-slate-600 mt-1">
              Manage medicines, stock levels, appointments, records, and missed-dose alerts.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setRole('parent')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              role === 'parent'
                ? 'border-emerald-700 bg-emerald-50/70'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <UserCheck className="w-6 h-6 text-emerald-700 mb-2" />
            <p className="font-bold text-slate-900">Elderly Parent</p>
            <p className="text-xs text-slate-600 mt-1">
              View daily medication photos, confirm doses as TAKEN, and view health info.
            </p>
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-slate-800 mb-1">
              Your Display Name
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-800 mb-1">
              Family Invite Code (Optional)
            </label>
            <input
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="e.g., TT-8492AB if joining an existing Care Circle"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-tabular"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Setting Up Account...' : 'Continue to Tablet Time'}
        </button>
      </form>
    </div>
  );
}
