import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FakeCard } from '../components/FakeCard.jsx';
import { REPORT_REASONS } from '../constants.js';
import { fullDate } from '../utils/time.js';
import { adminApi } from './api.js';
import { PeopleHeader } from './PeoplePage.jsx';
import { NewItems, Pager, QueryState, Select, StatusBadge, statusLabel, useAdminAction } from './ui.jsx';

const reasonLabel = Object.fromEntries(REPORT_REASONS.map((r) => [r.value, r.label]));
const FAKE_STATUS = { HIDDEN: 'Hidden since several people reported them', BANNED: 'Banned' };

/** Fakes that people reported. One answer settles every open report about the same fake. */
export function FakesPage() {
  const [filters, setFilters] = useState({ status: 'OPEN', page: 1 });
  const request = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const source = { queryKey: ['admin', 'fakes', request], queryFn: () => adminApi.fakeReports(request) };
  const query = useQuery({ ...source, placeholderData: keepPreviousData });
  const action = useAdminAction(({ id, ban }) => adminApi.decideFake(id, ban), 'Done.');
  return (
    <>
      <PeopleHeader>
        <Select label="Status" value={filters.status} onChange={(status) => setFilters({ status, page: 1 })} options={[['OPEN', 'Open'], ['RESOLVED', statusLabel('RESOLVED')], ['DISMISSED', statusLabel('DISMISSED')], ['', 'Every status']]} />
      </PeopleHeader>
      <NewItems query={query} {...source} label="New reports. Show them" />
      <QueryState query={query} empty={filters.status === 'OPEN' ? 'Nobody is reported.' : 'No reports match.'}>
        {({ items, page, pages, total }) => (
          <>
            <ul className="space-y-4">
              {items.map((r) => (
                <li key={r.id} className="card p-5">
                  <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <StatusBadge status={r.status} />
                    <span className="font-semibold">{reasonLabel[r.reason]}</span>
                    <span className="text-muted">Reported {fullDate(r.createdAt)}</span>
                  </p>
                  <div>
                    {r.fake ? <FakeCard fake={r.fake}>{FAKE_STATUS[r.fake.status] && <p className="mt-2 text-sm font-semibold text-danger">{FAKE_STATUS[r.fake.status]}</p>}</FakeCard> : <p className="p-4 text-sm text-muted">This fake has since been deleted.</p>}
                  </div>
                  {r.excerpt && (
                    <details className="mt-4">
                      <summary className="cursor-pointer font-semibold">The end of their chat, shared by the reporter</summary>
                      <ol className="mt-3 space-y-1 text-sm">
                        {r.excerpt.map((m, i) => <li key={i} className="wrap-anywhere whitespace-pre-wrap" dir="auto"><strong>{m.byReporter ? 'Reporter' : r.fake?.username ?? 'Reported'}:</strong> {m.text}</li>)}
                      </ol>
                    </details>
                  )}
                  {r.status === 'OPEN' && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {r.fake && <button type="button" className="btn-danger" disabled={action.isPending} onClick={() => action.mutate({ id: r.id, ban: true })}>Ban and remove their messages</button>}
                      <button type="button" className="btn-quiet" disabled={action.isPending} onClick={() => action.mutate({ id: r.id, ban: false })}>{r.fake?.status === 'HIDDEN' ? 'Show them again' : 'Keep them'}</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <Pager page={page} pages={pages} total={total} onPage={(p) => setFilters({ ...filters, page: p })} />
          </>
        )}
      </QueryState>
    </>
  );
}
