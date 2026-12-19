import { useState, type ReactNode } from 'react';
import {
  Home,
  User,
  Heart,
  Users,
  Gift,
  Package,
  Sparkles,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { SoundControl } from './SoundControl.tsx';
import type { SoundscapeId } from '../lib/atmosphere.ts';

export type AppPage =
  | 'home'
  | 'profile'
  | 'wishlist'
  | 'groups'
  | 'santa'
  | 'deliveries'
  | 'finale';

const NAV_ITEMS: Array<{ id: AppPage; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'profile', label: 'My Profile', icon: User },
  { id: 'wishlist', label: 'My Wishlist', icon: Heart },
  { id: 'groups', label: 'My Groups', icon: Users },
  { id: 'santa', label: 'My Santa', icon: Gift },
  { id: 'deliveries', label: 'Deliveries', icon: Package },
  { id: 'finale', label: 'Finale', icon: Sparkles },
];

const PAGE_TITLES: Record<AppPage, string> = {
  home: 'Home',
  profile: 'My Profile',
  wishlist: 'My Wishlist',
  groups: 'My Groups',
  santa: 'My Santa',
  deliveries: 'Deliveries',
  finale: 'Finale',
};

interface AppShellProps {
  page: AppPage;
  onNavigate: (page: AppPage) => void;
  onLogout: () => void;
  username: string;
  headerAction?: ReactNode;
  muted: boolean;
  onToggleMute: () => void;
  soundscape: SoundscapeId;
  onSelectSoundscape: (id: SoundscapeId) => void;
  volume: number;
  onChangeVolume: (v: number) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  children: ReactNode;
}

export function AppShell({
  page,
  onNavigate,
  onLogout,
  username,
  headerAction,
  muted,
  onToggleMute,
  soundscape,
  onSelectSoundscape,
  volume,
  onChangeVolume,
  reducedMotion,
  onToggleReducedMotion,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (next: AppPage) => {
    setMobileOpen(false);
    onNavigate(next);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between px-4 py-6">
      <div>
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="block px-3 text-left font-display text-xl font-semibold tracking-tight text-[#f4efe6] transition-colors hover:text-[#f4d38c] whitespace-nowrap shrink-0"
        >
          Secret Santa, Sorted
        </button>

        <nav aria-label="Main navigation" className="mt-8 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#13283c] text-[#f4d38c]'
                    : 'text-[#b7c2cc] hover:bg-[#0e1f30] hover:text-[#f4efe6]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#e8be6b]' : 'text-[#7f91a2]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-4 border-t border-[#e8be6b]/15 pt-5">
        <div className="px-1">
          <SoundControl
            muted={muted}
            onToggleMute={onToggleMute}
            soundscape={soundscape}
            onSelectSoundscape={onSelectSoundscape}
            volume={volume}
            onChangeVolume={onChangeVolume}
            reducedMotion={reducedMotion}
            onToggleReducedMotion={onToggleReducedMotion}
            placement="up"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            onLogout();
          }}
          className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#b7c2cc] transition-colors hover:bg-[#0e1f30] hover:text-[#f4efe6] whitespace-nowrap"
        >
          <LogOut className="h-4 w-4 shrink-0 text-[#7f91a2]" />
          <span>Log out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-screen w-full">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#e8be6b]/15 bg-[#08131f]/90 backdrop-blur-md lg:sticky lg:top-0 lg:block lg:h-screen lg:z-20">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-[#03080e]/75 backdrop-blur-xs"
          />
          <aside className="relative z-10 w-72 max-w-[82vw] border-r border-[#e8be6b]/20 bg-[#08131f]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#b7c2cc] hover:bg-[#112436] hover:text-[#f4efe6]"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#e8be6b]/12 bg-[#07111c]/88 px-4 backdrop-blur-md sm:h-16 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#f4efe6] hover:bg-[#112436] lg:hidden shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-medium text-[#b7c2cc]">
              {PAGE_TITLES[page]}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {headerAction}
            <button
              type="button"
              onClick={() => handleNav('profile')}
              className="hidden text-sm font-medium text-[#f4efe6] transition-colors hover:text-[#f4d38c] sm:inline whitespace-nowrap shrink-0"
            >
              {username}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-8 sm:px-8 sm:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
