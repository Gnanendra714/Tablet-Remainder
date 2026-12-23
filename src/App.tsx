import { useState } from 'react';
import { AppSection } from './types/care';
import { useCareCircle } from './hooks/useCareCircle';
import { isSupabaseConfigured } from './lib/supabase';
import { SupabaseConfigRequired } from './components/SupabaseConfigRequired';
import { TopBar } from './components/TopBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { ParentDashboard } from './components/ParentDashboard';
import { CaregiverDashboard } from './components/CaregiverDashboard';
import { MedicationManager } from './components/MedicationManager';
import { NotificationsCenter } from './components/NotificationsCenter';
import { AppointmentManager } from './components/AppointmentManager';
import { HealthRecordsVault } from './components/HealthRecordsVault';
import { SettingsView } from './components/SettingsView';
import { AdminConsole } from './components/AdminConsole';
import { AuthOnboardingModal } from './components/AuthOnboardingModal';
import { AuthModal } from './components/AuthModal';
import { ProfileConnectionsModal } from './components/ProfileConnectionsModal';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export default function App() {
  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [connectionsModalOpen, setConnectionsModalOpen] = useState(false);
  const care = useCareCircle();

  if (!isSupabaseConfigured) {
    return <SupabaseConfigRequired />;
  }

  const unreadCount = care.notifications.filter((n) => n.status === 'unread').length;
  const isSignedIn = Boolean(care.authUser && care.userAccount);
  const isPlatformAdmin =
    isSignedIn &&
    care.userAccount?.accountRole === 'admin' &&
    care.userAccount?.accountStatus !== 'suspended';

  const pendingApprovals = care.createdInvites.filter(
    (inv) =>
      inv.status === 'pending_approval' &&
      (!care.activeProfile || inv.profileId === care.activeProfile.id)
  );
  const pendingRequestedInvites = care.requestedInvites.filter(
    (inv) => inv.status === 'pending_approval'
  );
  const connectedCaregiversCount = care.activeProfile?.caregiverIds.length || 0;

  return (
    <div className="min-h-screen bg-slate-50/50 text-slate-900 flex flex-col pb-16 md:pb-0">
      <TopBar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        unreadNotifications={unreadCount}
        authUser={care.authUser}
        userAccount={care.userAccount}
        onSignIn={() => setAuthModalOpen(true)}
        onOpenAccount={() => setConnectionsModalOpen(true)}
      />

      <WorkspaceToolbar
        isSignedIn={isSignedIn}
        activeSection={activeSection}
        accountProfileRole={care.accountProfileRole}
        effectiveRole={care.effectiveRole}
        permissions={care.permissions}
        pendingApprovalCount={pendingApprovals.length}
        onChangeViewRole={care.setPreviewRoleView}
        profiles={care.profiles}
        activeProfile={care.activeProfile}
        onSelectProfile={care.setActiveProfileId}
        onRequestCareAccess={care.requestCareAccess}
        isPlatformAdmin={isPlatformAdmin}
        onOpenConnections={() => setConnectionsModalOpen(true)}
        onOpenSettings={() =>
          setActiveSection((prev) => (prev === 'settings' ? 'dashboard' : 'settings'))
        }
        onOpenAdmin={() =>
          setActiveSection((prev) => (prev === 'admin' ? 'dashboard' : 'admin'))
        }
        onSignIn={() => setAuthModalOpen(true)}
      />

      {/* Status Toast */}
      {care.statusBanner && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm font-medium ${
              care.statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : care.statusBanner.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {care.statusBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : care.statusBanner.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <Info className="w-4 h-4 shrink-0" />
              )}
              <span>{care.statusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => care.setStatusBanner(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
              aria-label="Close notification banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Compact Responsive Main Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-5">
        {care.liveLoading && isSignedIn ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-24 bg-white border border-slate-200 rounded-2xl animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-48 bg-white border border-slate-200 rounded-2xl animate-pulse" />
              <div className="h-48 bg-white border border-slate-200 rounded-2xl animate-pulse" />
            </div>
          </div>
        ) : activeSection === 'dashboard' ? (
          care.effectiveRole === 'parent' ? (
            <ParentDashboard
              isSignedIn={isSignedIn}
              canManageCare={care.canManageCare}
              canEditMedications={care.permissions.canEditMedications}
              canViewRecords={care.permissions.canViewRecords}
              userAccount={care.userAccount}
              profile={care.activeProfile}
              connectedCaregiversCount={connectedCaregiversCount}
              pendingCaregiverRequests={pendingApprovals}
              todaySchedule={care.todaySchedule}
              medications={care.medications}
              appointments={care.appointments}
              healthRecords={care.healthRecords}
              activityLogs={care.activityLogs}
              confirmingDoseKeys={care.confirmingDoseKeys}
              onSignIn={() => setAuthModalOpen(true)}
              onOpenConnections={() => setConnectionsModalOpen(true)}
              onApproveInvite={care.approveCareInvite}
              onRevokeInvite={care.revokeOrDeclineInvite}
              onConfirmTaken={care.confirmDoseTaken}
              onNavigate={setActiveSection}
            />
          ) : (
            <CaregiverDashboard
              isSignedIn={isSignedIn}
              userAccount={care.userAccount}
              canManageCare={care.canManageCare}
              permissions={care.permissions}
              profiles={care.profiles}
              activeProfile={care.activeProfile}
              pendingRequestedInvites={pendingRequestedInvites}
              onSelectProfile={care.setActiveProfileId}
              todaySchedule={care.todaySchedule}
              medications={care.medications}
              appointments={care.appointments}
              healthRecords={care.healthRecords}
              notifications={care.notifications}
              activityLogs={care.activityLogs}
              allActivityLogs={care.allActivityLogs}
              onSignIn={() => setAuthModalOpen(true)}
              onOpenConnections={() => setConnectionsModalOpen(true)}
              onGenerateInvite={care.generateInviteCode}
              onCreateProfile={care.createCareProfile}
              onConfirmDoseTaken={care.confirmDoseTaken}
              onRefillStock={care.refillMedicationStock}
              onDismissNotification={(n) => care.dismissNotification(n, 'dismissed')}
              onNavigate={setActiveSection}
            />
          )
        ) : activeSection === 'medications' ? (
          <MedicationManager
            isSignedIn={isSignedIn}
            profile={care.activeProfile}
            medications={care.medications}
            refillLogs={care.refillLogs}
            todaySchedule={care.todaySchedule}
            canViewSchedules={care.permissions.canViewSchedules}
            canEditMedications={care.permissions.canEditMedications}
            onSignIn={() => setAuthModalOpen(true)}
            onSaveMedication={care.saveMedication}
            onRefillStock={care.refillMedicationStock}
            onDeleteMedication={care.deleteMedication}
            onNavigateDashboard={() => setActiveSection('dashboard')}
          />
        ) : activeSection === 'notifications' ? (
          <NotificationsCenter
            isSignedIn={isSignedIn}
            profile={care.activeProfile}
            userAccount={care.userAccount}
            notifications={care.notifications}
            notificationsEnabled={Boolean(care.userAccount?.notificationsEnabled)}
            onEnablePush={care.enablePushNotifications}
            onUpdateStatus={care.dismissNotification}
          />
        ) : activeSection === 'appointments' ? (
          <AppointmentManager
            isSignedIn={isSignedIn}
            profile={care.activeProfile}
            appointments={care.appointments}
            canViewAppointments={care.permissions.canViewAppointments}
            canManageAppointments={care.permissions.canManageAppointments}
            onSaveAppointment={care.saveAppointment}
            onDeleteAppointment={care.deleteAppointment}
          />
        ) : activeSection === 'records' ? (
          <HealthRecordsVault
            isSignedIn={isSignedIn}
            profile={care.activeProfile}
            records={care.healthRecords}
            canViewRecords={care.permissions.canViewRecords}
            canEditRecords={care.permissions.canEditRecords}
            onUpdateProfile={care.updateCareProfileSettings}
            onSaveRecord={care.saveHealthRecord}
            onDeleteRecord={care.deleteHealthRecord}
          />
        ) : activeSection === 'admin' ? (
          <AdminConsole userAccount={care.userAccount} />
        ) : (
          <SettingsView
            isSignedIn={isSignedIn}
            authUser={care.authUser}
            userAccount={care.userAccount}
            profiles={care.profiles}
            activeProfile={care.activeProfile}
            permissions={care.permissions}
            connections={care.connections}
            createdInvites={care.createdInvites}
            requestedInvites={care.requestedInvites}
            onSignIn={() => setAuthModalOpen(true)}
            onUpdateSettings={care.updateUserSettings}
            onUpdateCareProfile={care.updateCareProfileSettings}
            onEnablePush={care.enablePushNotifications}
            onResetPassword={care.sendPasswordReset}
            onChangePassword={care.changeAccountPassword}
            onChangeEmail={care.changeAccountEmail}
            onDeleteAccount={care.deleteUserAccount}
            onSendVerificationEmail={care.sendVerificationEmailToUser}
            onSignOut={care.handleSignOut}
            onGenerateInvite={care.generateInviteCode}
            onRequestCareAccess={care.requestCareAccess}
            onApproveInvite={care.approveCareInvite}
            onRevokeInvite={care.revokeOrDeclineInvite}
            onUpdateCaregiverGranularPermissions={care.updateCaregiverGranularPermissions}
            onRemoveConnection={care.removeFamilyConnection}
          />
        )}
      </main>

      {/* Compact Footer */}
      <footer className="border-t border-slate-200 bg-white mt-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
          <p>
            <span className="font-semibold text-slate-800">Tablet Time</span> · Never miss a dose. Never worry alone.
          </p>
          <p>
            {isSignedIn
              ? 'Synced via Supabase PostgreSQL with Row Level Security'
              : 'Sign in or create an account to save medications and connect family'}
          </p>
        </div>
      </footer>

      {authModalOpen && (
        <AuthModal
          onClose={() => setAuthModalOpen(false)}
          onLoginEmail={care.loginWithEmailAccount}
          onRegisterEmail={care.registerWithEmailAccount}
          onResetPassword={care.sendPasswordReset}
          onGoogleSignIn={care.signInWithGoogleAccount}
        />
      )}

      {connectionsModalOpen && care.authUser && care.userAccount && (
        <ProfileConnectionsModal
          onClose={() => setConnectionsModalOpen(false)}
          authUser={care.authUser}
          userAccount={care.userAccount}
          profiles={care.profiles}
          activeProfile={care.activeProfile}
          permissions={care.permissions}
          connections={care.connections}
          createdInvites={care.createdInvites}
          requestedInvites={care.requestedInvites}
          onSelectProfile={care.setActiveProfileId}
          onUpdateProfileName={care.updateUserProfile}
          onSendVerificationEmail={care.sendVerificationEmailToUser}
          onGenerateInvite={care.generateInviteCode}
          onRequestCareAccess={care.requestCareAccess}
          onApproveInvite={care.approveCareInvite}
          onRevokeInvite={care.revokeOrDeclineInvite}
          onUpdateCaregiverPermission={care.updateCaregiverPermission}
          onRemoveConnection={care.removeFamilyConnection}
          onSignOut={care.handleSignOut}
        />
      )}

      {care.needsRoleOnboarding && care.authUser && (
        <AuthOnboardingModal
          defaultName={
            (care.authUser.user_metadata?.display_name as string) || 'Family Member'
          }
          onComplete={async (role, displayName, inviteCode) => {
            await care.completeOnboarding(role, displayName, inviteCode);
          }}
        />
      )}
    </div>
  );
}
