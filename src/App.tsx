import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import type { GroupSummaryView, UserProfileView } from '../shared/types.ts';
import { api, setAuthToken } from './lib/api.ts';
import { atmosphereAudio, type SoundscapeId } from './lib/atmosphere.ts';
import { SnowfallCanvas } from './components/SnowfallCanvas.tsx';
import { AppShell, type AppPage } from './components/AppShell.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { WishlistPage } from './pages/WishlistPage.tsx';
import { GroupsPage } from './pages/GroupsPage.tsx';
import { MySantaPage } from './pages/MySantaPage.tsx';
import { DeliveriesPage } from './pages/DeliveriesPage.tsx';
import { FinalePage } from './pages/FinalePage.tsx';

const PATH_TO_PAGE: Record<string, AppPage> = {
  '/': 'home',
  '/home': 'home',
  '/profile': 'profile',
  '/wishlist': 'wishlist',
  '/groups': 'groups',
  '/santa': 'santa',
  '/deliveries': 'deliveries',
  '/finale': 'finale',
};

const PAGE_TO_PATH: Record<AppPage, string> = {
  home: '/',
  profile: '/profile',
  wishlist: '/wishlist',
  groups: '/groups',
  santa: '/santa',
  deliveries: '/deliveries',
  finale: '/finale',
};

function readInitialRoute(): { page: AppPage; inviteCode: string | null } {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const joinMatch = path.match(/^\/join\/([a-zA-Z0-9_-]{3,24})$/i);
  if (joinMatch) {
    return { page: 'groups', inviteCode: joinMatch[1].toUpperCase() };
  }
  return { page: PATH_TO_PAGE[path] ?? 'home', inviteCode: null };
}

function readSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function App() {
  const initial = readInitialRoute();
  const [user, setUser] = useState<UserProfileView | null>(null);
  const [page, setPage] = useState<AppPage>(initial.page);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(initial.inviteCode);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groups, setGroups] = useState<GroupSummaryView[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);

  // Ambient holiday audio & reduced-motion preferences (never stores secrets)
  const [muted, setMuted] = useState(true);
  const [soundscape, setSoundscape] = useState<SoundscapeId>('hearth');
  const [volume, setVolume] = useState(0.55);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('sss_calm_motion');
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // ignore storage restrictions
    }
    return readSystemReducedMotion();
  });

  useEffect(() => {
    atmosphereAudio.setReducedMotion(reducedMotion);
    document.documentElement.classList.toggle('calm-motion', reducedMotion);
    try {
      window.localStorage.setItem('sss_calm_motion', reducedMotion ? '1' : '0');
    } catch {
      // ignore
    }
  }, [reducedMotion]);

  useEffect(() => {
    const onPop = () => {
      const next = readInitialRoute();
      setPage(next.page);
      if (next.inviteCode) setPendingInviteCode(next.inviteCode);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshGroups = useCallback(async () => {
    setGroupsLoading(true);
    try {
      const data = await api.getGroups();
      setGroups(data);
    } catch {
      // Individual pages surface their own errors cleanly
    } finally {
      setGroupsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshGroups();
    } else {
      setGroups([]);
    }
  }, [user, refreshGroups]);

  const navigate = useCallback((next: AppPage, groupId?: string) => {
    setPage(next);
    if (groupId !== undefined) setSelectedGroupId(groupId);
    const targetPath = PAGE_TO_PATH[next];
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [reducedMotion]);

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      atmosphereAudio.setMuted(next);
      return next;
    });
  };

  const handleSelectSoundscape = (id: SoundscapeId) => {
    setSoundscape(id);
    atmosphereAudio.setSoundscape(id);
  };

  const handleChangeVolume = (v: number) => {
    setVolume(v);
    atmosphereAudio.setVolume(v);
  };

  const handleAuthenticated = (token: string, profile: UserProfileView) => {
    setAuthToken(token);
    setUser(profile);
    if (pendingInviteCode) {
      navigate('groups');
    } else if (window.location.pathname === '/login') {
      navigate('home');
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Always clear local memory session
    }
    setAuthToken(null);
    setUser(null);
    setSelectedGroupId(null);
    setPage('home');
    window.history.pushState(null, '', '/');
  };

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <SnowfallCanvas reducedMotion={reducedMotion} density={user ? 'normal' : 'lush'} />

      {!user ? (
        <LoginPage
          onAuthenticated={handleAuthenticated}
          onDoorsOpening={() => atmosphereAudio.playDoorOpen()}
          pendingInviteCode={pendingInviteCode}
          muted={muted}
          onToggleMute={handleToggleMute}
          soundscape={soundscape}
          onSelectSoundscape={handleSelectSoundscape}
          volume={volume}
          onChangeVolume={handleChangeVolume}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => setReducedMotion((v) => !v)}
        />
      ) : (
        <AppShell
          page={page}
          onNavigate={(next) => navigate(next)}
          onLogout={handleLogout}
          username={user.username}
          muted={muted}
          onToggleMute={handleToggleMute}
          soundscape={soundscape}
          onSelectSoundscape={handleSelectSoundscape}
          volume={volume}
          onChangeVolume={handleChangeVolume}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => setReducedMotion((v) => !v)}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              {page === 'home' && (
                <HomePage
                  user={user}
                  groups={groups}
                  loading={groupsLoading}
                  onNavigate={navigate}
                />
              )}
              {page === 'profile' && (
                <ProfilePage
                  user={user}
                  onUserUpdated={setUser}
                  onNavigate={(next) => navigate(next)}
                />
              )}
              {page === 'wishlist' && (
                <WishlistPage
                  onCountChanged={(count) =>
                    setUser((prev) => (prev ? { ...prev, wishlistCount: count } : prev))
                  }
                />
              )}
              {page === 'groups' && (
                <GroupsPage
                  groups={groups}
                  selectedGroupId={selectedGroupId}
                  onSelectGroupId={setSelectedGroupId}
                  onGroupsChanged={refreshGroups}
                  onNavigate={navigate}
                  initialJoinCode={pendingInviteCode}
                  onClearInitialJoinCode={() => setPendingInviteCode(null)}
                />
              )}
              {page === 'santa' && (
                <MySantaPage
                  selectedGroupId={selectedGroupId}
                  onSelectGroupId={setSelectedGroupId}
                  onNavigate={(next) => navigate(next)}
                  onGroupsChanged={refreshGroups}
                  reducedMotion={reducedMotion}
                />
              )}
              {page === 'deliveries' && (
                <DeliveriesPage
                  onNavigate={navigate}
                  onGroupsChanged={refreshGroups}
                  reducedMotion={reducedMotion}
                />
              )}
              {page === 'finale' && (
                <FinalePage
                  selectedGroupId={selectedGroupId}
                  onSelectGroupId={setSelectedGroupId}
                  onNavigate={(next) => navigate(next)}
                  onGroupsChanged={refreshGroups}
                  reducedMotion={reducedMotion}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </AppShell>
      )}
    </MotionConfig>
  );
}
