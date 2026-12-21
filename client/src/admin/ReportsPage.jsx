import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { REPORT_REASONS } from '../constants.js';
import { fullDate } from '../utils/time.js';
import { adminApi } from './api.js';
import { MessageBody } from './MessagesPage.jsx';
import { NewItems, PageHeader, Pager, QueryState, Select, StatusBadge, statusLabel, useAdminAction } from './ui.jsx';

const reasonLabel = Object.fromEntries(REPORT_REASONS.map((r) => [r.value, r.label]));

export function ReportsPage() {
  const [filters, setFilters] = useState({ status: 'OPEN', reason: '', page: 1 });
  const request = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const source = { queryKey: ['admin', 'reports', request], queryFn: () => adminApi.reports(request) };
  const query = useQuery({ ...source, placeholderData: keepPreviousData });
  const action = useAdminAction(({ id, ...body }) => adminApi.updateReport(id, body), 'Report closed.');

  return (
    <>
      <PageHeader title="Reports">
        <Select label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status, page: 1 })} options={[['OPEN', 'Open'], ['RESOLVED', statusLabel('RESOLVED')], ['DISMISSED', statusLabel('DISMISSED')], ['', 'Every status']]} />
        <Select label="Reason" value={filters.reason} onChange={(reason) => setFilters({ ...filters, reason, page: 1 })} options={[['', 'Every reason'], ...REPORT_REASONS.map((r) => [r.value, r.label])]} />
      </PageHeader>
      <NewItems query={query} {...source} label="New reports. Show them" />
      <QueryState query={query} empty={filters.status === 'OPEN' ? 'No open reports.' : 'No reports match.'}>
        {({ items, page, pages, total }) => (
          <>
            <ul className="space-y-3">
              {items.map((r) => (
                <li key={r.id} className="card p-5">
                  <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <StatusBadge status={r.status} />
                    <span className="font-semibold">{reasonLabel[r.reason]}</span>
                    <span className="text-muted">Reported {fullDate(r.createdAt)}</span>
                  </p>
                  <div className="rounded-2xl bg-sunken p-4">
                    {r.message ? <MessageBody message={r.message} /> : <p className="text-sm text-muted">This message has since been deleted.</p>}
                  </div>
                  {r.status === 'OPEN' && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {['APPROVED', 'PENDING_REVIEW'].includes(r.message?.status) && (
                        <button type="button" className="btn-danger" disabled={action.isPending} onClick={() => action.mutate({ id: r.id, status: 'RESOLVED', messageStatus: 'REMOVED' })}>Remove message</button>
                      )}
                      {r.message?.status === 'PENDING_REVIEW' && (
                        <button type="button" className="btn-quiet" disabled={action.isPending} onClick={() => action.mutate({ id: r.id, status: 'DISMISSED', messageStatus: 'APPROVED' })}>Publish it again</button>
                      )}
                      <button type="button" className="btn-quiet" disabled={action.isPending} onClick={() => action.mutate({ id: r.id, status: 'DISMISSED' })}>Dismiss report</button>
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
