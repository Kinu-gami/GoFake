import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, ChevronLeft, ChevronRight, CircleCheck, CircleX, Clock, EyeOff, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../hooks/useToast.jsx';

const STATUS = {
  APPROVED: { label: 'Published', icon: CircleCheck, className: 'bg-accent-soft text-accent' },
  PENDING_REVIEW: { label: 'Waiting', icon: Clock, className: 'bg-warn-soft text-warn' },
  REJECTED: { label: 'Rejected', icon: CircleX, className: 'bg-danger-soft text-danger' },
  REMOVED: { label: 'Removed', icon: Trash2, className: 'bg-sunken text-muted' },
  OPEN: { label: 'Open', icon: Clock, className: 'bg-warn-soft text-warn' },
  RESOLVED: { label: 'Resolved', icon: CircleCheck, className: 'bg-accent-soft text-accent' },
  DISMISSED: { label: 'Dismissed', icon: CircleX, className: 'bg-sunken text-muted' },
  ACTIVE: { label: 'Active', icon: CircleCheck, className: 'bg-accent-soft text-accent' },
  HIDDEN: { label: 'Hidden', icon: EyeOff, className: 'bg-warn-soft text-warn' },
  BANNED: { label: 'Banned', icon: Ban, className: 'bg-danger-soft text-danger' },
};
export const statusLabel = (status) => STATUS[status]?.label ?? status;

export function StatusBadge({ status }) {
  const { label, icon: Icon, className } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>
      <Icon className="size-3.5" aria-hidden /> {label}
    </span>
  );
}

export const humanize = (key = '') => key.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

/** A mutation that refreshes every admin screen afterwards and says what happened. */
export function useAdminAction(mutationFn, doneText) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['admin'] });
      if (doneText) toast.success(doneText);
    },
    onError: (err) => toast.error(err.message),
  });
}

export function PageHeader({ title, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-4xl font-medium tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Select({ label, value, onChange, options }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="field w-auto pr-8">
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

/** Searches on Enter, and shows everything again as soon as it is emptied. */
export function SearchBox({ label, placeholder, value, onSearch }) {
  const [text, setText] = useState(value);
  return (
    <form role="search" onSubmit={(e) => (e.preventDefault(), onSearch(text.trim()))} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" aria-label={label} placeholder={placeholder} value={text} onChange={(e) => (setText(e.target.value), !e.target.value && onSearch(''))} className="field w-56 pl-9 sm:pl-9" />
    </form>
  );
}

/**
 * Looks for newer items than a list shows, and offers them. The list does not move by itself:
 * someone about to press Approve must not find another message under the pointer.
 */
export function NewItems({ query, queryKey, queryFn, label }) {
  const { data: latest } = useQuery({ queryKey: [...queryKey, 'latest'], queryFn, refetchInterval: 10_000, retry: false });
  const shown = new Set(query.data?.items.map((item) => item.id));
  if (!query.data || query.isFetching || !latest?.items.some((item) => !shown.has(item.id))) return null;
  return <button type="button" onClick={() => query.refetch()} className="btn-primary mb-4"><RefreshCw className="size-4" aria-hidden /> {label}</button>;
}

/** Loading, error and empty states for every list. */
export function QueryState({ query, empty, children }) {
  if (query.isPending) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (query.isError)
    return (
      <div role="alert" className="py-16 text-center">
        <p>{query.error.message}</p>
        <button type="button" className="btn-quiet mt-3" onClick={() => query.refetch()}>Try again</button>
      </div>
    );
  if (empty && query.data.items.length === 0)
    return <p className="rounded-card border border-dashed border-line py-16 text-center text-muted">{empty}</p>;
  return children(query.data);
}

export function Pager({ page, pages, total, onPage }) {
  if (pages <= 1) return <p className="mt-4 text-sm text-muted">{total} in total</p>;
  return (
    <nav aria-label="Pages" className="mt-5 flex items-center justify-between gap-3 text-sm">
      <span className="text-muted">Page {page} of {pages}, {total} in total</span>
      <span className="flex gap-2">
        <button type="button" className="btn-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" aria-hidden /> Previous</button>
        <button type="button" className="btn-quiet" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <ChevronRight className="size-4" aria-hidden /></button>
      </span>
    </nav>
  );
}
