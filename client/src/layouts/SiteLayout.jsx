import { Bell, House, MessagesSquare, Users, VenetianMask } from 'lucide-react';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Portrait } from '../components/Portrait.jsx';
import { ThemeButton } from '../components/ThemeButton.jsx';
import { APP_NAME } from '../constants.js';
import { useMe } from '../hooks/usePeople.js';
import { countVisit } from '../utils/visit.js';

export const Logo = () => (
  <span className="flex items-center gap-2 font-display text-2xl leading-none">
    <img src="/favicon.svg" alt="" className="size-9" /> {APP_NAME}
  </span>
);

const Badge = ({ count, className = '' }) =>
  count > 0 && <span className={`grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-on-accent tabular-nums ${className}`}>{count}<span className="sr-only"> new</span></span>;

const topLink = ({ isActive }) => `flex min-h-10 items-center gap-2 rounded-full px-4 font-semibold ${isActive ? 'bg-ink text-canvas' : 'hover:bg-ink/10'}`;
const tabLink = ({ isActive }) => `relative flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-xs font-semibold ${isActive ? 'text-accent' : 'text-muted'}`;
const MORE = [['about', 'About'], ['guidelines', 'Rules'], ['privacy', 'Privacy'], ['terms', 'Terms']];

export function SiteLayout() {
  useEffect(countVisit, []);
  const { pathname } = useLocation();
  const { profile, unread, news } = useMe();
  const chatting = pathname.startsWith('/chats/'); // a conversation fills the screen on phones
  useEffect(() => {
    window.scrollTo(0, 0); // returns a promise in newer browsers, which must not become the cleanup
  }, [pathname]);
  return (
    <div className={`flex min-h-dvh flex-col overflow-x-clip ${chatting ? '' : 'max-sm:pb-16'}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-canvas">Skip to content</a>
      <header className={`sticky top-0 z-30 bg-canvas/92 backdrop-blur-md ${chatting ? 'max-sm:hidden' : ''}`}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label={`${APP_NAME} home`}><Logo /></Link>
          <div className="flex items-center gap-1">
            <nav aria-label="Main" className="flex items-center gap-1 max-sm:hidden">
              <NavLink to="/" end className={topLink}>Feed</NavLink>
              <NavLink to="/people" className={topLink}>People</NavLink>
              {profile && <NavLink to="/chats" className={topLink}>Chats <Badge count={unread} /></NavLink>}
            </nav>
            <ThemeButton />
            {profile && (
              <NavLink to="/news" aria-label={news > 0 ? `What's new, ${news}` : "What's new"} title="What's new" className={({ isActive }) => `relative grid size-10 place-items-center rounded-full ${isActive ? 'bg-ink text-canvas' : 'hover:bg-ink/10'}`}>
                <Bell className="size-5" aria-hidden /> <Badge count={news} className="absolute -top-0.5 -right-0.5" />
              </NavLink>
            )}
            {profile && <Link to={`/u/${profile.username}`} aria-label={`Your fake, ${profile.username}`} title={profile.username} className="ml-1 rounded-full max-sm:hidden"><Portrait fake={profile} className="size-11" /></Link>}
            {profile === null && <Link to="/go-fake" className="btn-primary">Go fake</Link>}
          </div>
        </div>
      </header>
      {profile?.paused && <p role="status" className="bg-warn-soft px-4 py-3 text-center text-warn">Several people reported your fake, so it's hidden until we've looked at it.</p>}
      <main id="main" className={`mx-auto w-full max-w-6xl flex-1 sm:px-6 sm:py-8 ${chatting ? '' : 'px-4 py-6'}`}><Outlet /></main>
      {!pathname.startsWith('/chats') && (
        <footer className="mx-auto mt-8 flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 py-6 text-sm text-muted sm:px-6">
          <span>Nobody here is who they say they are. Made by <a href="https://x.com/GamiKrinal" target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-ink">Krinal Gami</a>.</span>
          <nav aria-label="More" className="flex flex-wrap gap-x-5">
            {MORE.map(([to, label]) => <Link key={to} to={`/${to}`} className="py-2 hover:text-ink">{label}</Link>)}
          </nav>
        </footer>
      )}
      {!chatting && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
          <NavLink to="/" end className={tabLink}><House className="size-6" aria-hidden /> Feed</NavLink>
          <NavLink to="/people" className={tabLink}><Users className="size-6" aria-hidden /> People</NavLink>
          {profile && <NavLink to="/chats" className={tabLink}><MessagesSquare className="size-6" aria-hidden /> Chats <Badge count={unread} className="absolute top-1 left-1/2 ml-1.5" /></NavLink>}
          {profile
            ? <NavLink to={`/u/${profile.username}`} className={tabLink}><Portrait fake={profile} className="size-6" /> Me</NavLink>
            : <NavLink to="/go-fake" className={tabLink}><VenetianMask className="size-6" aria-hidden /> Go fake</NavLink>}
        </nav>
      )}
    </div>
  );
}
