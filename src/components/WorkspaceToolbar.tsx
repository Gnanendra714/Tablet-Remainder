import { useState } from 'react';
import { KeyRound, Settings, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { AppSection, CareProfile, UserRole } from '../types/care';
import { DerivedProfilePermissions } from '../lib/permissions';

interface WorkspaceToolbarProps {
  isSignedIn: boolean;
  activeSection: AppSection;
  accountProfileRole: UserRole;
  effectiveRole: UserRole;
  permissions: DerivedProfilePermissions;
  pendingApprovalCount: number;
  onChangeViewRole: (role: UserRole) => void;
  profiles: CareProfile[];
  activeProfile: CareProfile | null;
  onSelectProfile: (id: string) => void;
  onRequestCareAccess: (code: string, relationship: string) => Promise<{ ok: boolean; message: string }>;
  isPlatformAdmin?: boolean;
  onOpenConnections: () => void;
  onOpenSettings: () => void;
  onOpenAdmin?: () => void;
  onSignIn: () => void;
}

export function WorkspaceToolbar({
  isSignedIn,
  activeSection,
  accountProfileRole,
  effectiveRole,
  permissions,
  pendingApprovalCount,
  onChangeViewRole,
  profiles,
  activeProfile,
  onSelectProfile,
  onRequestCareAccess,
  isPlatformAdmin = false,
  onOpenConnections,
  onOpenSettings,
  onOpenAdmin,
  onSignIn,
}: WorkspaceToolbarProps) {
  const [showInviteInput, setShowInviteInput] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [relationship, setRelationship] = useState('Family Caregiver');
  const [claiming, setClaiming] = useState(false);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setClaiming(true);
    try {
      const res = await onRequestCareAccess(inviteCode, relationship);
      if (res.ok) {
        setInviteCode('');
        setShowInviteInput(false);
      }
    } finally {
      setClaiming(false);
    }
  };

  const canSwitchView = !isSignedIn || accountProfileRole === 'caregiver';

  const permissionText = !activeProfile
    ? `${accountProfileRole} account`
    : permissions.permissionSummary === 'owner_parent'
    ? 'Parent access'
    : permissions.permissionSummary === 'manage'
    ? 'Caregiver · Can Manage'
    : 'Caregiver · View Only';

  return (
    <section
      aria-label="Care workspace controls"
      className="bg-slate-50 border-b border-slate-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Cloud Status & Active Parent Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            {isSignedIn ? (
              <span>
                <span className="font-semibold text-slate-900">Cloud Sync Active</span>
                {' · '}
                <span className="capitalize">{permissionText}</span>
              </span>
            ) : (
              <span>Sign in to save medications and connect with family</span>
            )}
          </div>

          {profiles.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <label htmlFor="active-parent-select" className="sr-only">
                Active Care Profile
              </label>
              <select
                id="active-parent-select"
                value={activeProfile?.id || ''}
                onChange={(e) => onSelectProfile(e.target.value)}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.parentName} ({p.relationLabel})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Right: Parent View / Caregiver View Switch, Family Actions & Settings */}
        <div className="flex flex-wrap items-center gap-2">
          {canSwitchView && (
            <div className="inline-flex items-center p-0.5 bg-white border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeViewRole('parent')}
                className={`min-h-[30px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  effectiveRole === 'parent'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Parent View
              </button>
              <button
                type="button"
                onClick={() => onChangeViewRole('caregiver')}
                className={`min-h-[30px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  effectiveRole === 'caregiver'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Caregiver View
              </button>
            </div>
          )}

          {isSignedIn ? (
            <>
              <button
                type="button"
                onClick={onOpenConnections}
                className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  Family & Invites
                  {pendingApprovalCount > 0 ? ` (${pendingApprovalCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowInviteInput((v) => !v)}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-emerald-700" />
                <span>Enter Code</span>
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  activeSection === 'settings'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>

              {isPlatformAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    activeSection === 'admin'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'border-slate-300 bg-slate-100 text-slate-900 hover:bg-slate-200'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Admin</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Sign In or Create Account
            </button>
          )}
        </div>
      </div>

      {showInviteInput && isSignedIn && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-2.5">
          <form
            onSubmit={handleClaim}
            className="bg-white border border-blue-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="Enter family invite code (e.g., TT-AB12CD)"
              className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
            />
            <input
              type="text"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
              placeholder="Relationship (e.g., Daughter)"
              className="min-w-[140px] min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs"
            />
            <button
              type="submit"
              disabled={claiming}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
            >
              {claiming ? 'Sending...' : 'Request Access'}
            </button>
            <button
              type="button"
              onClick={() => setShowInviteInput(false)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
