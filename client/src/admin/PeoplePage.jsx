import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink } from 'react-router';
import { Dialog } from '../components/Dialog.jsx';
import { Portrait } from '../components/Portrait.jsx';
import { TimeAgo } from '../components/TimeAgo.jsx';
import { fullDate } from '../utils/time.js';
import { adminApi } from './api.js';
import { dashboardQuery } from './OverviewPage.jsx';
import { NewItems, PageHeader, Pager, QueryState, SearchBox, Select, StatusBadge, statusLabel, useAdminAction } from './ui.jsx';

const tab = ({ isActive }) => `rounded-full px-4 py-2 text-sm font-semibold transition-colors ${isActive ? 'bg-ink text-canvas' : 'hover:bg-sunken'}`;

/** The same heading over both lists: everyone, and the ones somebody reported. */
export function PeopleHeader({ children }) {
  const { data } = useQuery(dashboardQuery);
  return (
    <>
      <PageHeader title="People">{children}</PageHeader>
      <nav aria-label="People" className="mb-5 flex gap-1">
        <NavLink to="/admin/fakes" end className={tab}>Everyone</NavLink>
        <NavLink to="/admin/fakes/reported" className={tab}>Reported{data?.fakeReports > 0 && ` (${data.fakeReports})`}</NavLink>
      </nav>
    </>
  );
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Person({ fake, children }) {
  return (
    <li className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
      <Portrait fake={fake} className="size-14" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {fake.status === 'ACTIVE' ? <Link to={`/u/${fake.username}`} target="_blank" className="font-semibold wrap-anywhere underline-offset-3 hover:underline">{fake.username}</Link> : <><span className="font-semibold wrap-anywhere">{fake.username}</span> <StatusBadge status={fake.status} /></>}
        </p>
        {fake.description && <p className="mt-1 wrap-anywhere whitespace-pre-wrap" dir="auto">{fake.description}</p>}
        {fake.location && <p className="text-sm wrap-anywhere text-muted" dir="auto">{fake.location}</p>}
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <Link to={`/admin/messages?fake=${fake.id}`} className="text-accent underline underline-offset-3">{count(fake.messages, 'message', 'messages')}</Link>
          <span>{count(fake.followers, 'follower', 'followers')}</span>
          {fake.openReports > 0 && <Link to="/admin/fakes/reported" className="font-semibold text-danger underline underline-offset-3">{count(fake.openReports, 'open report', 'open reports')}</Link>}
          <span>Joined {fullDate(fake.joinedAt)}</span>
          <span>Last here <TimeAgo value={fake.seenAt} /></span>
        </p>
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </li>
  );
}

function BanDialog({ fake, onClose, action }) {
  return (
    <Dialog title={`Ban ${fake.username}?`} onClose={onClose}>
      <p>They are signed out, can't sign in again, and nobody can find them. Everything they posted is removed, and a photo of theirs is deleted for good.</p>
      <p className="mt-2">You can take the ban back later, but their messages stay removed.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
        <button type="button" disabled={action.isPending} onClick={() => action.mutate({ id: fake.id, ban: true }, { onSuccess: onClose })} className="btn-danger">Ban</button>
      </div>
    </Dialog>
  );
}

/** Everyone who made a fake, the newest first. */
export function PeoplePage() {
  const [filters, setFilters] = useState({ q: '', status: '', page: 1 });
  const [banning, setBanning] = useState(null);
  const request = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const source = { queryKey: ['admin', 'people', request], queryFn: () => adminApi.fakes(request) };
  const query = useQuery({ ...source, placeholderData: keepPreviousData });
  const action = useAdminAction(({ id, ban }) => adminApi.banFake(id, ban), 'Done.');
  const update = (changes) => setFilters({ ...filters, page: 1, ...changes });
  return (
    <>
      <PeopleHeader>
        <SearchBox label="Search people" placeholder="Name" value={filters.q} onSearch={(q) => update({ q })} />
        <Select label="Status" value={filters.status} onChange={(status) => update({ status })} options={[['', 'Every status'], ...['ACTIVE', 'HIDDEN', 'BANNED'].map((s) => [s, statusLabel(s)])]} />
      </PeopleHeader>
      <NewItems query={query} {...source} label="New people. Show them" />
      <QueryState query={query} empty={filters.q || filters.status ? 'Nobody matches.' : 'Nobody has made a fake yet.'}>
        {({ items, page, pages, total }) => (
          <>
            <ul className="card divide-y divide-line">
              {items.map((fake) => (
                <Person key={fake.id} fake={fake}>
                  {fake.status !== 'ACTIVE' && <button type="button" className="btn-quiet" disabled={action.isPending} onClick={() => action.mutate({ id: fake.id, ban: false })}><RotateCcw className="size-4" aria-hidden /> {fake.status === 'BANNED' ? 'Unban' : 'Show again'}</button>}
                  {fake.status !== 'BANNED' && <button type="button" className="btn-danger" onClick={() => setBanning(fake)}><Ban className="size-4" aria-hidden /> Ban</button>}
                </Person>
              ))}
            </ul>
            <Pager page={page} pages={pages} total={total} onPage={(p) => update({ page: p })} />
          </>
        )}
      </QueryState>
      {banning && <BanDialog fake={banning} action={action} onClose={() => setBanning(null)} />}
    </>
  );
}
