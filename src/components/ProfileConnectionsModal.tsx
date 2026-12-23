import { useEffect, useState } from 'react';
import type { AuthUser } from '../lib/supabase';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  MailCheck,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CareConnection,
  CareInvite,
  CarePermission,
  CareProfile,
  UserAccount,
  UserRole,
} from '../types/care';
import { DerivedProfilePermissions } from '../lib/permissions';

interface ProfileConnectionsModalProps {
  onClose: () => void;
  authUser: AuthUser;
  userAccount: UserAccount;
  profiles: CareProfile[];
  activeProfile: CareProfile | null;
  permissions: DerivedProfilePermissions;
  connections: CareConnection[];
  createdInvites: CareInvite[];
  requestedInvites: CareInvite[];
  onSelectProfile: (id: string) => void;
  onUpdateProfileName: (name: string) => Promise<void>;
  onSendVerificationEmail: () => Promise<void>;
  onGenerateInvite: (targetRole: UserRole, permission: CarePermission) => Promise<string>;
  onRequestCareAccess: (code: string, relationship: string) => Promise<{ ok: boolean; message: string }>;
  onApproveInvite: (invite: CareInvite, permission: CarePermission) => Promise<void>;
  onRevokeInvite: (invite: CareInvite) => Promise<void>;
  onUpdateCaregiverPermission: (uid: string, permission: CarePermission) => Promise<void>;
  onRemoveConnection: (uid: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ProfileConnectionsModal({
  onClose,
  authUser,
  userAccount,
  profiles,
  activeProfile,
  permissions,
  connections,
  createdInvites,
  requestedInvites,
  onSelectProfile,
  onUpdateProfileName,
  onSendVerificationEmail,
  onGenerateInvite,
  onRequestCareAccess,
  onApproveInvite,
  onRevokeInvite,
  onUpdateCaregiverPermission,
  onRemoveConnection,
  onSignOut,
}: ProfileConnectionsModalProps) {
  const [editingName, setEditingName] = useState(userAccount.displayName);
  const [savingName, setSavingName] = useState(false);

  const [invitePermission, setInvitePermission] = useState<CarePermission>('view');
  const [latestCode, setLatestCode] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  const [joinCode, setJoinCode] = useState('');
  const [joinRelation, setJoinRelation] = useState('Family Caregiver');
  const [joining, setJoining] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setEditingName(userAccount.displayName);
  }, [userAccount.displayName]);

  const isParentViewAccount =
    permissions.isParentOnProfile || userAccount.role === 'parent';

  const pendingApprovals = createdInvites.filter(
    (inv) =>
      inv.status === 'pending_approval' &&
      (!activeProfile || inv.profileId === activeProfile.id)
  );
  const openInvites = createdInvites.filter(
    (inv) =>
      inv.status === 'open' && (!activeProfile || inv.profileId === activeProfile.id)
  );
  const activeConnections = connections.filter((c) => c.status === 'approved');
  const legacyCaregiverIds = (activeProfile?.caregiverIds || []).filter(
    (uid) => !activeConnections.some((c) => c.uid === uid)
  );

  const myPendingRequests = requestedInvites.filter(
    (inv) => inv.status === 'pending_approval'
  );

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingName.trim()) return;
    setSavingName(true);
    try {
      await onUpdateProfileName(editingName);
    } finally {
      setSavingName(false);
    }
  };

  const handleGenerate = async (targetRole: UserRole) => {
    const code = await onGenerateInvite(
      targetRole,
      targetRole === 'parent' ? 'manage' : invitePermission
    );
    if (code) {
      setLatestCode(code);
    }
  };

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode(''), 2000);
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setJoinFeedback(null);
    try {
      const res = await onRequestCareAccess(joinCode, joinRelation);
      setJoinFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setJoinCode('');
      }
    } finally {
      setJoining(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-connections-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="max-w-2xl w-full bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-5 my-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <h2 id="profile-connections-title" className="text-xl font-bold text-slate-900">
              Account & Family Connections
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Manage your profile, invitation codes, and authorized family access.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label="Close account modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* User Profile Management */}
        <section className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-blue-700 capitalize">
                {userAccount.role} Account
              </p>
              <p className="text-xs text-slate-600 mt-0.5">{userAccount.email}</p>
            </div>

            <div className="flex items-center gap-2">
              {authUser.email_confirmed_at ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <MailCheck className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onSendVerificationEmail}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Verify Email
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  await onSignOut();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveName} className="flex flex-wrap items-center gap-2">
            <label htmlFor="profile-display-name" className="sr-only">
              Display Name
            </label>
            <input
              id="profile-display-name"
              type="text"
              required
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
            />
            <button
              type="submit"
              disabled={savingName || editingName.trim() === userAccount.displayName}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {savingName ? 'Saving...' : 'Update Name'}
            </button>
          </form>
        </section>

        {/* Parent Section: Generate Invite Codes, Approve Requests, Manage Caregivers */}
        {isParentViewAccount && activeProfile && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Invite Family Caregivers
                  </h3>
                  <p className="text-xs text-slate-600">
                    Share a unique code with your child or caregiver. You approve every request before data is shared.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={invitePermission}
                  onChange={(e) => setInvitePermission(e.target.value as CarePermission)}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  aria-label="Default caregiver permission"
                >
                  <option value="view">Default: View Only</option>
                  <option value="manage">Default: View & Manage</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleGenerate('caregiver')}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Generate Family Code</span>
                </button>
              </div>

              {latestCode && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-blue-950">
                    Share code:{' '}
                    <span className="font-mono-tabular font-bold px-2 py-0.5 bg-white rounded border border-blue-200">
                      {latestCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(latestCode)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedCode === latestCode ? 'Copied' : 'Copy Code'}</span>
                  </button>
                </div>
              )}

              {openInvites.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Active Unused Codes ({openInvites.length})
                  </p>
                  <div className="space-y-1.5">
                    {openInvites.map((inv) => (
                      <div
                        key={inv.code}
                        className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                      >
                        <div>
                          <span className="font-mono-tabular font-bold text-slate-900">
                            {inv.code}
                          </span>{' '}
                          <span className="text-slate-500">
                            · {inv.requestedPermission === 'manage' ? 'Can Manage' : 'View Only'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopy(inv.code)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
                          >
                            {copiedCode === inv.code ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRevokeInvite(inv)}
                            className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Pending Caregiver Approval Requests */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Pending Caregiver Requests ({pendingApprovals.length})
              </h3>
              {pendingApprovals.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No pending requests. When a family member enters your code, they will appear here for approval.
                </p>
              ) : (
                <div className="space-y-2">
                  {pendingApprovals.map((inv) => (
                    <div
                      key={inv.code}
                      className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {inv.requesterName || 'Caregiver'}
                        </p>
                        <p className="text-xs text-slate-600">
                          {inv.relationship || 'Family Member'} · Code {inv.code}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onApproveInvite(inv, 'view')}
                          className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Approve View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onApproveInvite(inv, 'manage')}
                          className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve Manage</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRevokeInvite(inv)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Authorized Caregivers List */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Authorized Family Caregivers ({activeConnections.length + legacyCaregiverIds.length})
              </h3>
              {activeConnections.length === 0 && legacyCaregiverIds.length === 0 ? (
                <p className="text-xs text-slate-500">No caregivers connected yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {activeConnections.map((conn) => (
                    <div
                      key={conn.uid}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{conn.name}</p>
                        <p className="text-xs text-slate-500">{conn.relationship}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={conn.permission}
                          onChange={(e) =>
                            onUpdateCaregiverPermission(
                              conn.uid,
                              e.target.value as CarePermission
                            )
                          }
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                          aria-label={`Permission for ${conn.name}`}
                        >
                          <option value="view">View Only</option>
                          <option value="manage">View & Manage</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => onRemoveConnection(conn.uid)}
                          className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  ))}
                  {legacyCaregiverIds.map((uid) => (
                    <div
                      key={uid}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Connected Caregiver
                        </p>
                        <p className="text-xs text-slate-500 font-mono-tabular">
                          ID: {uid.slice(0, 10)}…
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveConnection(uid)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Allow Parent to Claim a Caregiver-Created Profile */}
            <form
              onSubmit={handleRequestSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Have a Parent Invite Code From Family?
                </h3>
                <p className="text-xs text-slate-600">
                  If your caregiver already created a profile for you, enter their parent invite code here to link it.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter parent invite code (e.g., TT-AB12CD)"
                  className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-mono-tabular"
                />
                <button
                  type="submit"
                  disabled={joining}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  {joining ? 'Linking...' : 'Claim Profile'}
                </button>
              </div>
              {joinFeedback && (
                <p
                  className={`text-xs font-medium ${
                    joinFeedback.ok ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {joinFeedback.text}
                </p>
              )}
            </form>
          </section>
        )}

        {/* Caregiver Section: Enter Invitation Code, Pending Requests, Connected Parents */}
        {!isParentViewAccount && (
          <section className="space-y-4">
            <form
              onSubmit={handleRequestSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Connect to a Parent Account
                </h3>
                <p className="text-xs text-slate-600">
                  Enter the invitation code shared by your parent to request access.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Enter invitation code (e.g., TT-AB12CD)"
                      className="w-full min-h-[40px] pl-8 pr-3 rounded-xl border border-slate-300 text-xs font-mono-tabular"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={joinRelation}
                  onChange={(e) => setJoinRelation(e.target.value)}
                  placeholder="Relationship (Daughter)"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={joining}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {joining ? 'Sending Request...' : 'Request Parent Access'}
              </button>

              {joinFeedback && (
                <p
                  className={`text-xs font-medium ${
                    joinFeedback.ok ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {joinFeedback.text}
                </p>
              )}
            </form>

            {myPendingRequests.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Pending Approval Requests ({myPendingRequests.length})
                </h3>
                <div className="space-y-1.5">
                  {myPendingRequests.map((inv) => (
                    <div
                      key={inv.code}
                      className="text-xs bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between"
                    >
                      <span className="font-semibold text-slate-900">
                        {inv.parentName} ({inv.code})
                      </span>
                      <span className="text-amber-800 font-semibold">
                        Awaiting Parent Approval
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Connected Parents ({profiles.length})
              </h3>
              {profiles.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No connected parents yet. Request access using an invitation code above.
                </p>
              ) : (
                <div className="space-y-2">
                  {profiles.map((p) => {
                    const selected = p.id === activeProfile?.id;
                    const canEdit =
                      Array.isArray(p.editorCaregiverIds) &&
                      p.editorCaregiverIds.includes(authUser.id);
                    return (
                      <div
                        key={p.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                          selected ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Users className="w-4 h-4 text-blue-700 shrink-0" />
                          <div>
                            <p className="text-sm font-bold text-slate-900">{p.parentName}</p>
                            <p className="text-xs text-slate-500">
                              {p.relationLabel} ·{' '}
                              <span className="font-semibold text-slate-700">
                                {canEdit ? 'View & Manage Permitted' : 'View Only Access'}
                              </span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProfile(p.id);
                            onClose();
                          }}
                          className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                            selected
                              ? 'bg-blue-600 text-white'
                              : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {selected ? 'Selected' : 'View Dashboard'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Active Profile Family Circle Snapshot for Editor Caregivers if Parent not linked yet */}
        {!isParentViewAccount && activeProfile && activeProfile.parentUid === '' && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-950">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
                <span>
                  {activeProfile.parentName} does not have a linked Parent account yet.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleGenerate('parent')}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer shrink-0"
              >
                Invite Parent
              </button>
            </div>
            {latestCode && (
              <p className="text-xs text-blue-900">
                Parent Invite Code:{' '}
                <span className="font-mono-tabular font-bold bg-white px-2 py-0.5 rounded border border-blue-200">
                  {latestCode}
                </span>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
