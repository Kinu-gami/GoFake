import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Flag, MessageSquareText, VenetianMask } from 'lucide-react';
import { Link } from 'react-router';
import { Face } from '../components/Face.jsx';
import { adminApi } from './api.js';
import { Count, DailyBars, RankedBars, Stat, StatStrip, TideChart } from './Charts.jsx';
import { PageHeader, QueryState, StatusBadge } from './ui.jsx';

export const dashboardQuery = { queryKey: ['admin', 'dashboard'], queryFn: adminApi.dashboard, refetchInterval: 10_000 };

/** The one thing to know on opening the dashboard: does anything need a person? */
const CALM = { color: 3, shape: 0, eyes: 1, mouth: 0, extra: 0 };
const AWAKE = { color: 1, shape: 0, eyes: 2, mouth: 4, extra: 0 };

function NeedsYou({ pending, open, fakes }) {
  const calm = pending + open + fakes === 0;
  const jobs = [
    { count: pending, label: 'Messages to review', to: '/admin/messages?status=PENDING_REVIEW', icon: MessageSquareText },
    { count: open, label: 'Open reports', to: '/admin/reports', icon: Flag },
    { count: fakes, label: 'Reported fakes', to: '/admin/fakes/reported', icon: VenetianMask },
  ];
  return (
    <section className={`flex flex-col overflow-hidden rounded-card p-6 ${calm ? 'bg-accent-soft' : 'bg-warn-soft'}`}>
      <Face avatar={calm ? CALM : AWAKE} cutout className="mb-5 size-20" />
      <h2 className="text-3xl leading-tight font-medium">{calm ? 'All calm. Nothing needs you.' : 'Waiting for you'}</h2>
      {calm ? (
        <p className="mt-3">New messages are being checked as they arrive.</p>
      ) : (
        <ul className="mt-auto space-y-2 pt-6">
          {jobs.filter((job) => job.count > 0).map(({ count, label, to, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="group flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 font-medium">
                <Icon className="size-4 text-warn" aria-hidden /> <span>{label} ({count})</span>
                <ArrowRight className="ml-auto size-4 transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every message ends up in one of four places. Each row opens that list. */
function Outcomes({ messages }) {
  const rows = [['APPROVED', messages.published], ['PENDING_REVIEW', messages.pending], ['REJECTED', messages.rejected, 'deleted after 30 days'], ['REMOVED', messages.removed]];
  return (
    <section className="card p-6">
      <h2 className="text-xl font-medium">Where messages end up</h2>
      <p className="mt-1 text-sm text-muted">{messages.total} in all</p>
      <ul className="mt-4">
        {rows.map(([status, count, note]) => (
          <li key={status}>
            <Link to={`/admin/messages?status=${status}`} className="-mx-3 block rounded-xl px-3 py-2.5 hover:bg-sunken">
              <span className="flex items-center gap-3 text-sm">
                <StatusBadge status={status} /> {note && <span className="text-muted">{note}</span>}
                <span className="ml-auto text-lg font-semibold tabular-nums"><Count value={count} /></span>
              </span>
              <span aria-hidden className="mt-2 block h-1.5"><span className="block h-full rounded-r-[4px] bg-chart transition-[width] duration-700" style={{ width: `${(count / Math.max(1, messages.total)) * 100}%` }} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const KINDS = { search: 'Search engines (organic)', social: 'Social media', invite: 'Invite links', direct: 'Direct or an app', other: 'Other websites', unknown: 'Not recorded (before sources were tracked)' };

/** Where the last 30 days' visitors came from: by kind, and the top sources. */
function Sources({ sources }) {
  const byKind = Object.entries(KINDS)
    .map(([kind, label]) => ({ label, count: sources.filter((s) => s.kind === kind).reduce((sum, s) => sum + s.count, 0) }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
  const top = sources.slice(0, 10).map((s) => ({ label: s.name, count: s.count }));
  const empty = 'Nobody yet. Share your link!';
  return (
    <>
      <div className="min-w-0 xl:col-span-5"><RankedBars title="How visitors found GoFake (30 days)" rows={byKind} empty={empty} /></div>
      <div className="min-w-0 xl:col-span-7"><RankedBars title="Top sources (30 days)" rows={top} empty={empty} /></div>
    </>
  );
}

export function OverviewPage() {
  const query = useQuery(dashboardQuery);
  return (
    <>
      <PageHeader title="Overview" />
      <QueryState query={query}>
        {({ messages, reactions, reports, fakeReports, daily, visitors }) => (
          <div className="grid gap-4 xl:grid-cols-12">
            <section aria-label="Visitors" className="min-w-0 xl:col-span-12">
              <StatStrip>
                <Stat label="Visitors today" value={visitors.today} />
                <Stat label="Last 7 days" value={visitors.week} />
                <Stat label="Last 30 days" value={visitors.month} />
                <Stat label="Since the start" value={visitors.total} note="Each browser counts once a day." />
              </StatStrip>
            </section>
            <div className="min-w-0 xl:col-span-12"><DailyBars title="Visitors" rows={daily} field="visitors" unit="Visitors" /></div>
            <Sources sources={visitors.sources} />
            <div className="min-w-0 xl:col-span-8"><TideChart title="Messages received" rows={daily} field="messages" unit="Messages" /></div>
            <div className="grid xl:col-span-4"><NeedsYou pending={messages.pending} open={reports.open} fakes={fakeReports} /></div>
            <div className="min-w-0 xl:col-span-5"><Outcomes messages={messages} /></div>
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
              <DailyBars title="Reactions" rows={daily} field="reactions" unit="Reactions" />
              <p className="px-2 text-muted">
                Since the beginning, people have answered each other <strong className="text-ink">{reactions}</strong> {reactions === 1 ? 'time' : 'times'} with a reaction, and reported something <strong className="text-ink">{reports.total}</strong> {reports.total === 1 ? 'time' : 'times'}.
              </p>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
