import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { AdSlot } from '../components/Ads.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { adminApi } from './api.js';
import { PageHeader, QueryState, useAdminAction } from './ui.jsx';

const PLACEMENTS = { feed: 'Between messages', banner: 'Banner above the messages', sidebar: 'Desktop sidebar' };
const BLANK = { title: '', description: '', type: 'sponsored', imageUrl: '', destinationUrl: '', adsenseSlot: '', placement: 'feed', active: true, startDate: '', endDate: '' };

// <input type="datetime-local"> has no time zone: show and read it in the administrator's own.
const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const toIso = (local) => (local ? new Date(local).toISOString() : null);

function adState(ad) {
  const now = Date.now();
  if (!ad.active) return 'Off';
  if (ad.startDate && Date.parse(ad.startDate) > now) return 'Scheduled';
  if (ad.endDate && Date.parse(ad.endDate) <= now) return 'Ended';
  return 'Live';
}

const Field = ({ label, hint, children }) => (
  <label className="block text-sm font-medium">{label}{hint && <span className="font-normal text-muted"> {hint}</span>}<span className="mt-1 block">{children}</span></label>
);

function AdForm({ ad, onClose }) {
  const [form, setForm] = useState(() =>
    ad
      ? { ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, ad[k] ?? ''])), startDate: toLocal(ad.startDate), endDate: toLocal(ad.endDate) }
      : BLANK,
  );
  const save = useAdminAction(adminApi.saveAd, 'Ad saved.');
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), className: 'field' });
  const submit = (e) => {
    e.preventDefault();
    const body = { ...form, startDate: toIso(form.startDate), endDate: toIso(form.endDate) };
    save.mutate(ad ? { id: ad.id, ...body } : body, { onSuccess: onClose });
  };
  return (
    <Dialog title={ad ? 'Edit ad' : 'New ad'} onClose={onClose} size="max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type"><select {...bind('type')}><option value="sponsored">Sponsored</option><option value="adsense">Google AdSense</option></select></Field>
          <Field label="Placement"><select {...bind('placement')}>{Object.entries(PLACEMENTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </div>
        <Field label="Title" hint={form.type === 'adsense' ? '(only shown here)' : undefined}><input {...bind('title')} required maxLength={90} /></Field>
        {form.type === 'sponsored' ? (
          <>
            <Field label="Description" hint="(optional)"><input {...bind('description')} maxLength={200} /></Field>
            <Field label="Destination URL"><input {...bind('destinationUrl')} type="url" required placeholder="https://" /></Field>
            <Field label="Image URL" hint="(optional, 16:9)"><input {...bind('imageUrl')} type="url" placeholder="https://" /></Field>
          </>
        ) : (
          <Field label="Ad slot id" hint="(digits, from AdSense)"><input {...bind('adsenseSlot')} required inputMode="numeric" /></Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" hint="(optional)"><input {...bind('startDate')} type="datetime-local" /></Field>
          <Field label="Ends" hint="(optional)"><input {...bind('endDate')} type="datetime-local" /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="size-4 accent-accent" /> Active</label>
        {save.isError && <p role="alert" className="text-sm text-danger">{save.error.message}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-quiet" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={save.isPending}>Save ad</button></div>
      </form>
    </Dialog>
  );
}

function Settings({ settings }) {
  const [form, setForm] = useState(settings);
  const save = useAdminAction(adminApi.saveAdSettings, 'Placements saved.');
  return (
    <form onSubmit={(e) => (e.preventDefault(), save.mutate({ ...form, feedFrequency: Number(form.feedFrequency) }))} className="card mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 p-5 text-sm">
      <span className="font-semibold">Placements</span>
      {Object.entries(PLACEMENTS).map(([key, label]) => (
        <label key={key} className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={form[`${key}Enabled`]} onChange={(e) => setForm({ ...form, [`${key}Enabled`]: e.target.checked })} /> {label}</label>
      ))}
      <label className="flex items-center gap-2">One ad every <input type="number" min={3} max={50} required aria-label="Messages between ads" value={form.feedFrequency} onChange={(e) => setForm({ ...form, feedFrequency: e.target.value })} className="field w-20" /> messages</label>
      <button type="submit" className="btn-quiet ml-auto" disabled={save.isPending}>Save placements</button>
    </form>
  );
}

export function AdsPage() {
  const [editing, setEditing] = useState(null); // null | 'new' | ad
  const [deleting, setDeleting] = useState(null);
  const query = useQuery({ queryKey: ['admin', 'ads'], queryFn: adminApi.ads });
  const toggle = useAdminAction(adminApi.saveAd, 'Saved.');
  const remove = useAdminAction(adminApi.deleteAd, 'Ad deleted.');
  return (
    <>
      <PageHeader title="Ads"><button type="button" className="btn-primary" onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> New ad</button></PageHeader>
      <QueryState query={query}>
        {({ items, settings }) => (
          <>
            <Settings settings={settings} />
            {items.length === 0 && <p className="rounded-card border border-dashed border-line py-16 text-center text-muted">No ads yet. Placements without an ad show nothing.</p>}
            <ul className="space-y-3">
              {items.map((ad) => (
                <li key={ad.id} className="card grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="mb-3 text-sm"><span className="font-semibold">{adState(ad)}</span><span className="text-muted"> · {PLACEMENTS[ad.placement]}</span></p>
                    {ad.type === 'sponsored' ? <AdSlot ad={ad} placement="preview" /> : <p className="rounded-card bg-sunken p-4 text-sm">{ad.title}: Google AdSense, slot {ad.adsenseSlot}</p>}
                  </div>
                  <div className="flex items-start gap-2">
                    <button type="button" className="btn-quiet" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: ad.id, active: !ad.active })}>{ad.active ? 'Turn off' : 'Turn on'}</button>
                    <button type="button" className="btn-quiet px-3" aria-label={`Edit ${ad.title}`} onClick={() => setEditing(ad)}><Pencil className="size-4" aria-hidden /></button>
                    <button type="button" className="btn-danger px-3" aria-label={`Delete ${ad.title}`} onClick={() => setDeleting(ad)}><Trash2 className="size-4" aria-hidden /></button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryState>
      {editing && <AdForm ad={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Dialog title="Delete this ad?" onClose={() => setDeleting(null)}>
          <p>“{deleting.title}” will be deleted for good. To pause it instead, turn it off.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setDeleting(null)}>Cancel</button>
            <button type="button" className="btn-danger" disabled={remove.isPending} onClick={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}>Delete ad</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
