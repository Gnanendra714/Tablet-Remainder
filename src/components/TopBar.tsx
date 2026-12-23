import {
  Bell,
  Calendar,
  FileHeart,
  Home,
  LogIn,
  Pill,
  ShieldPlus,
  UserCircle2,
} from 'lucide-react';
import { type AuthUser, sanitizeSafeUrl } from '../lib/supabase';
import { AppSection, UserAccount } from '../types/care';

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  unreadNotifications: number;
  authUser: AuthUser | null;
  userAccount: UserAccount | null;
  onSignIn: () => void;
  onOpenAccount: () => void;
}

const NAV_ITEMS: { id: AppSection; label: string; icon: typeof Home }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'medications', label: 'Medications', icon: Pill },
  { id: 'notifications', label: 'Alerts', icon: Bell },
  { id: 'appointments', label: 'Appointments', icon: Calendar },
  { id: 'records', label: 'Health Records', icon: FileHeart },
];

export function TopBar({
  activeSection,
  onSelectSection,
  unreadNotifications,
  authUser,
  userAccount,
  onSignIn,
  onOpenAccount,
}: TopBarProps) {
  const avatarUrl = sanitizeSafeUrl(
    userAccount?.photoUrl || (authUser?.user_metadata?.avatar_url as string) || ''
  );

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand mark */}
          <button
            type="button"
            onClick={() => onSelectSection('dashboard')}
            className="flex items-center gap-2 text-left whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded-lg py-1 cursor-pointer"
          >
            <span className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <ShieldPlus className="w-4 h-4" />
            </span>
            <span className="text-base font-bold tracking-tight text-slate-900">
              Tablet Time
            </span>
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer ${
                    isActive
                      ? 'text-blue-700 font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {item.id === 'notifications' && unreadNotifications > 0
                    ? ` (${unreadNotifications})`
                    : ''}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary account action */}
          <div className="shrink-0">
            {authUser ? (
              <button
                type="button"
                onClick={onOpenAccount}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[38px] cursor-pointer"
                title={userAccount?.email || authUser.email || 'Account & Family'}
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <UserCircle2 className="w-4 h-4 text-blue-700" />
                )}
                <span className="max-w-[140px] truncate">
                  {userAccount?.displayName ||
                    (authUser.user_metadata?.display_name as string) ||
                    'Account'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 min-h-[38px] cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Compact Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200"
      >
        <div className="grid grid-cols-5 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors ${
                  isActive ? 'text-blue-700 font-semibold' : 'text-slate-600'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] mt-0.5 whitespace-nowrap truncate max-w-full">
                  {item.id === 'records'
                    ? 'Records'
                    : item.id === 'notifications' && unreadNotifications > 0
                    ? `Alerts (${unreadNotifications})`
                    : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
