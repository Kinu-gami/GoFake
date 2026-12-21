import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChartColumn, Flag, LayoutDashboard, LogOut, Megaphone, MessageSquareText, ScrollText, ShieldCheck, VenetianMask } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { ADMIN_ROLES } from '../constants.js';
import { ThemeButton } from '../components/ThemeButton.jsx';
import { Logo } from '../layouts/SiteLayout.jsx';
import { AdsPage } from './AdsPage.jsx';
import { AnalyticsPage } from './AnalyticsPage.jsx';
import { adminApi } from './api.js';
import { AuditPage } from './AuditPage.jsx';
import { FakesPage } from './FakesPage.jsx';
import { MessagesPage } from './MessagesPage.jsx';
import { dashboardQuery, OverviewPage } from './OverviewPage.jsx';
import { PeoplePage } from './PeoplePage.jsx';
import { ReportsPage } from './ReportsPage.jsx';
import { CodeField, SecurityPage } from './SecurityPage.jsx';

const LINKS = [
  { to: 'overview', label: 'Overview', icon: LayoutDashboard },
  { to: 'messages', label: 'Messages', icon: MessageSquareText },
  { to: 'reports', label: 'Reports', icon: Flag },
  { to: 'fakes', label: 'People', icon: VenetianMask },
  { to: 'moderation', label: 'Moderation', icon: ChartColumn },
  { to: 'ads', label: 'Ads', icon: Megaphone, adminOnly: true },
  { to: 'audit', label: 'Audit log', icon: ScrollText, adminOnly: true },
  { to: 'security', label: 'Security', icon: ShieldCheck },
];

const Door = ({ children }) => <main className="grid min-h-dvh place-items-center p-4">{children}</main>;

function Login() {
  const client = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const login = useMutation({
    mutationFn: adminApi.login,
    onSuccess: (admin) => client.setQueryData(['admin', 'me'], admin),
    onError: (err) => {
      if (err.code === 'CODE_REQUIRED') setNeedsCode(true);
      if (err.code === 'CODE_INVALID') setCode('');
    },
  });
  const problem = login.isError && login.error.code !== 'CODE_REQUIRED' && <p role="alert" className="text-sm text-danger">{login.error.message}</p>;
  if (needsCode)
    return (
      <Door>
        <form className="card w-full max-w-sm space-y-4 p-7 shadow-float" onSubmit={(e) => (e.preventDefault(), login.mutate({ email, password, code }))}>
          <Logo />
          <h1 className="text-2xl font-medium">Enter your code</h1>
          <p className="text-sm text-muted">Open the authenticator app on your phone. If you don't have it, use one of your recovery codes.</p>
          <CodeField value={code} onChange={setCode} label="Code" autoFocus />
          {problem}
          <button type="submit" disabled={login.isPending} className="btn-primary w-full">{login.isPending ? 'Signing in…' : 'Sign in'}</button>
          <button type="button" className="btn-quiet w-full" onClick={() => (setNeedsCode(false), setCode(''), setPassword(''), login.reset())}>Back</button>
        </form>
      </Door>
    );
  return (
    <Door>
      <form className="card w-full max-w-sm space-y-4 p-7 shadow-float" onSubmit={(e) => (e.preventDefault(), login.mutate({ email, password }))}>
        <Logo />
        <h1 className="text-2xl font-medium">Administration</h1>
        <label className="block text-sm font-medium">Email
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1" />
        </label>
        <label className="block text-sm font-medium">Password
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="field mt-1" />
        </label>
        {problem}
        <button type="submit" disabled={login.isPending} className="btn-primary w-full">{login.isPending ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Door>
  );
}

export default function AdminApp() {
  const { pathname } = useLocation();
  const client = useQueryClient();
  const me = useQuery({ queryKey: ['admin', 'me'], queryFn: adminApi.me, staleTime: 60_000, retry: false });
  const logout = useMutation({
    mutationFn: adminApi.logout,
    onSettled: () => {
      client.removeQueries({ queryKey: ['admin'], predicate: (q) => q.queryKey[1] !== 'me' });
      client.resetQueries({ queryKey: ['admin', 'me'] });
    },
  });
  const { data: counts } = useQuery({ ...dashboardQuery, enabled: me.isSuccess });
  useEffect(() => {
    document.title = 'Administration · GoFake';
    const meta = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' });
    document.head.append(meta);
    return () => meta.remove();
  }, []);

  if (me.isPending) return <p role="status" className="grid min-h-dvh place-items-center text-muted">Loading…</p>;
  if (me.isError) {
    if (me.error.status === 401) return <Login />;
    return (
      <div role="alert" className="grid min-h-dvh place-items-center text-center">
        <div><p>{me.error.message}</p><button type="button" className="btn-quiet mt-3" onClick={() => me.refetch()}>Try again</button></div>
      </div>
    );
  }

  const isAdmin = me.data.role === ADMIN_ROLES.ADMIN;
  const links = LINKS.filter((l) => isAdmin || !l.adminOnly);
  const here = links.findIndex((l) => pathname.startsWith(`/admin/${l.to}`));
  const waiting = { messages: counts?.messages.pending, reports: counts?.reports.open, fakes: counts?.fakeReports };
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <header className="border-line bg-surface max-lg:border-b lg:sticky lg:top-4 lg:m-4 lg:mr-0 lg:flex lg:h-[calc(100dvh-2rem)] lg:flex-col lg:rounded-card lg:border lg:shadow-card">
        <div className="flex items-center justify-between px-5 pt-4 lg:pt-5"><Logo /><ThemeButton /></div>
        <nav aria-label="Administration" className="relative flex gap-1 overflow-x-auto p-3 lg:mt-4 lg:flex-1 lg:flex-col">
          {/* Slides to the page you open. Rows are 2.75rem with a 0.25rem gap. */}
          {here >= 0 && <span aria-hidden className="absolute inset-x-3 top-3 h-11 rounded-2xl bg-accent transition-transform duration-500 ease-[cubic-bezier(0.3,1.3,0.5,1)] max-lg:hidden" style={{ transform: `translateY(${here * 3}rem)` }} />}
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={`/admin/${to}`} className={({ isActive }) => `relative flex h-11 shrink-0 items-center gap-2.5 rounded-2xl px-3.5 text-sm font-medium transition-colors ${isActive ? 'text-on-accent max-lg:bg-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`}>
              <Icon className="size-4" aria-hidden /> {label}
              {waiting[to] > 0 && <span className="ml-auto rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn tabular-nums">{waiting[to]}<span className="sr-only"> waiting</span></span>}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-2 text-sm">
          <span className="min-w-0"><span className="block truncate" title={me.data.email}>{me.data.email}</span><span className="text-xs text-muted capitalize">{me.data.role}</span></span>
          <button type="button" aria-label="Sign out" title="Sign out" onClick={() => logout.mutate()} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken"><LogOut className="size-4" aria-hidden /></button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl min-w-0 p-4 sm:p-8">
        {!me.data.twoStep && pathname.endsWith('/overview') && (
          <p className="mb-6 rounded-xl bg-pop-soft px-4 py-3 text-sm">
            Your account is protected by a password only. <Link to="/admin/security" className="font-semibold text-accent underline underline-offset-3">Add a code from your phone</Link>
          </p>
        )}
        <Routes>
          <Route path="overview" element={<OverviewPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="fakes" element={<PeoplePage />} />
          <Route path="fakes/reported" element={<FakesPage />} />
          <Route path="moderation" element={<AnalyticsPage canChange={isAdmin} />} />
          {isAdmin && <Route path="ads" element={<AdsPage />} />}
          {isAdmin && <Route path="audit" element={<AuditPage />} />}
          <Route path="security" element={<SecurityPage admin={me.data} />} />
          <Route path="*" element={<Navigate to="/admin/overview" replace />} />
        </Routes>
      </main>
    </div>
  );
}
