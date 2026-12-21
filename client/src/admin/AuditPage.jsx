import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fullDate } from '../utils/time.js';
import { adminApi } from './api.js';
import { PageHeader, Pager, QueryState, statusLabel } from './ui.jsx';

const ACTIONS = {
  'auth.login': () => 'Signed in',
  'auth.logout': () => 'Signed out',
  'auth.two_step_on': () => 'Turned on phone codes',
  'auth.two_step_off': () => 'Turned off phone codes',
  'message.status': (d) => `Set a message to ${statusLabel(d?.status).toLowerCase()}`,
  'report.update': (d) => `Set a report to ${statusLabel(d?.status).toLowerCase()}`,
  'fake.ban': () => 'Banned a fake',
  'fake.allow': () => 'Let a fake back in',
  'fake.keep': () => 'Kept a reported fake',
  'ad.create': (d) => `Created the ad “${d?.title}”`,
  'ad.update': (d) => `Changed an ad (${d?.fields?.join(', ')})`,
  'ad.delete': (d) => `Deleted the ad “${d?.title}”`,
  'moderation.settings': (d) => `Set unclear messages to ${{ wait: 'wait for a person', refuse: 'be rejected automatically', publish: 'be accepted automatically' }[d?.unclear]}`,
  'ad.settings': () => 'Changed ad placements',
};

export function AuditPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['admin', 'audit', page], queryFn: () => adminApi.auditLogs({ page }), placeholderData: keepPreviousData });
  return (
    <>
      <PageHeader title="Audit log" />
      <QueryState query={query} empty="Nothing recorded yet.">
        {({ items, pages, total }) => (
          <>
            <div className="card overflow-x-auto" role="region" aria-label="Entries" tabIndex={0}>
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="text-muted"><tr>{['When', 'Who', 'What', 'Id'].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {items.map((entry) => (
                    <tr key={entry._id} className="border-t border-line">
                      <td className="px-5 py-3 whitespace-nowrap tabular-nums">{fullDate(entry.createdAt)}</td>
                      <td className="px-5 py-3">{entry.adminEmail}</td>
                      <td className="px-5 py-3">{ACTIONS[entry.action]?.(entry.details) ?? entry.action}</td>
                      <td className="px-5 py-3 font-mono text-xs text-muted">{entry.targetId ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={pages} total={total} onPage={setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}
