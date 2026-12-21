import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Trash2, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { fullDate } from '../utils/time.js';
import { adminApi } from './api.js';
import { humanize, NewItems, PageHeader, Pager, QueryState, SearchBox, Select, StatusBadge, statusLabel, useAdminAction } from './ui.jsx';

export function MessageBody({ message }) {
  const flags = message.moderation?.categories ?? [];
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm text-muted"><span className="font-semibold text-ink">{message.displayName}</span>, {fullDate(message.createdAt)}
        {message.parentId && <>, <Link to={`/admin/messages?q=${message.parentId}`} className="text-accent underline underline-offset-3">comment on this message</Link></>}
      </p>
      {message.content && (
        // Messages have no length limit, so a long one scrolls inside its own box.
        <p dir="auto" tabIndex={message.content.length > 1500 ? 0 : undefined} className="mt-1.5 max-h-96 overflow-y-auto wrap-anywhere whitespace-pre-wrap">{message.content}</p>
      )}
      {message.gif && <img src={message.gif.url} alt={message.gif.title} loading="lazy" referrerPolicy="no-referrer" className="mt-2 max-h-48 rounded-xl" />}
      {message.photo && (
        <a href={adminApi.photoUrl(message.id)} target="_blank" rel="noreferrer" className="mt-2 block w-fit">
          <img src={adminApi.photoUrl(message.id)} alt="Attached photo, opens in full" width={message.photo.width} height={message.photo.height} loading="lazy" className="h-auto max-h-72 w-auto max-w-full rounded-xl" />
        </a>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <StatusBadge status={message.status} />
        {flags.length > 0 && <span>Flagged for: {flags.map(humanize).join(', ')}</span>}
        {message.reportCount > 0 && <span>{message.reportCount} {message.reportCount === 1 ? 'report' : 'reports'}</span>}
        {message.moderation?.automatic && !message.reviewedByAdmin && <span className="text-muted">Unclear, decided automatically</span>}
        {message.reviewedByAdmin && <span className="text-muted">Reviewed by a person</span>}
        {message.retryAt && <span className="text-muted">Automatic check tries again {fullDate(message.retryAt)}</span>}
      </div>
    </div>
  );
}

export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const filters = {
    status: params.get('status') ?? '',
    reported: params.get('reported') ?? '',
    q: params.get('q') ?? '',
    fake: params.get('fake') ?? '',
    page: Number(params.get('page') ?? 1),
  };
  const update = (changes) =>
    setParams(Object.fromEntries(Object.entries({ ...filters, page: 1, ...changes }).filter(([k, v]) => v && !(k === 'page' && v === 1))));

  const request = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const source = { queryKey: ['admin', 'messages', request], queryFn: () => adminApi.messages(request) };
  const query = useQuery({ ...source, placeholderData: keepPreviousData });
  const action = useAdminAction(({ id, status }) => adminApi.setMessageStatus(id, status), 'Saved.');
  const set = (id, status) => action.mutate({ id, status });

  return (
    <>
      <PageHeader title="Messages">
        <SearchBox label="Search messages" placeholder="Text, name or id" value={filters.q} onSearch={(q) => update({ q })} />
        <Select label="Status" value={filters.status} onChange={(status) => update({ status })} options={[['', 'Every status'], ...['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REMOVED'].map((s) => [s, statusLabel(s)])]} />
        <Select label="Reports" value={filters.reported} onChange={(reported) => update({ reported })} options={[['', 'Reported or not'], ['true', 'Reported only']]} />
      </PageHeader>
      {filters.fake && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-pop-soft px-4 py-2.5 text-sm">
          Only what one person wrote. <button type="button" onClick={() => update({ fake: '' })} className="font-semibold underline underline-offset-3">Show everyone's messages</button>
        </p>
      )}
      <NewItems query={query} {...source} label="New messages. Show them" />
      <QueryState query={query} empty="No messages match.">
        {({ items, page, pages, total }) => (
          <>
            <ul className="card divide-y divide-line">
              {items.map((m) => (
                <li key={m.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
                  <MessageBody message={m} />
                  <div className="flex shrink-0 gap-2">
                    {m.status !== 'APPROVED' && <button type="button" className="btn-quiet" disabled={action.isPending} onClick={() => set(m.id, 'APPROVED')}><Check className="size-4" aria-hidden /> Approve</button>}
                    {m.status === 'PENDING_REVIEW' && <button type="button" className="btn-danger" disabled={action.isPending} onClick={() => set(m.id, 'REJECTED')}><X className="size-4" aria-hidden /> Reject</button>}
                    {m.status === 'APPROVED' && <button type="button" className="btn-danger" disabled={action.isPending} onClick={() => set(m.id, 'REMOVED')}><Trash2 className="size-4" aria-hidden /> Remove</button>}
                  </div>
                </li>
              ))}
            </ul>
            <Pager page={page} pages={pages} total={total} onPage={(p) => update({ page: p })} />
          </>
        )}
      </QueryState>
    </>
  );
}
