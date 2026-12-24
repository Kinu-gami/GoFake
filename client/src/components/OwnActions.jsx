import { useQuery } from '@tanstack/react-query';
import { LoaderCircle, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useDeleteMessage, useEditMessage } from '../hooks/useFeed.js';
import { useMe } from '../hooks/usePeople.js';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';
import { Dialog } from './Dialog.jsx';
import { SupportPanel } from './SupportPanel.jsx';

/** Whether the fake I'm wearing wrote this. Nobody can tell for messages posted without one. */
export function useIsMine(message) {
  const { profile } = useMe();
  return Boolean(profile && message.author && message.author.id === profile.id);
}

function EditDialog({ message, what, onClose }) {
  const fieldId = useId();
  const field = useRef(null);
  const [text, setText] = useState(null); // null until something is typed
  const [support, setSupport] = useState(false);
  const toast = useToast();
  // A feed has only the opening of a long message.
  const whole = useQuery({ queryKey: ['message', message.id], queryFn: () => api.message(message.id), enabled: Boolean(message.truncated), staleTime: Infinity, retry: false });
  const before = message.truncated ? whole.data?.content : message.content;
  const now = text ?? before ?? '';
  const save = useEditMessage(message);
  const loaded = before !== undefined;
  const hasPicture = Boolean(message.gif || message.photo);
  const ready = loaded && now.trim() !== before.trim() && (now.trim() || hasPicture) && !save.isPending;

  useEffect(() => {
    if (!loaded) return;
    const frame = requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

  function submit(e) {
    e.preventDefault();
    if (!ready) return;
    setSupport(false);
    save.mutate(now, {
      onSuccess: (result) => {
        toast.success('Changed.');
        if (result.support) setSupport(true);
        else onClose();
      },
      onError: (err) => setSupport(Boolean(err.support)),
    });
  }

  return (
    <Dialog title={`Edit your ${what}`} onClose={onClose} size="max-w-xl">
      {whole.isError ? (
        <div role="alert"><p>{whole.error.message}</p><button type="button" onClick={() => whole.refetch()} className="btn-quiet mt-3">Try again</button></div>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor={fieldId} className="sr-only">Your {what}</label>
          <textarea id={fieldId} ref={field} value={now} onChange={(e) => setText(e.target.value)} disabled={!loaded} placeholder={loaded ? '' : 'Loading…'} rows={5} dir="auto" className="field max-h-[45dvh] resize-none leading-relaxed" />
          <p className="mt-2 text-sm text-muted">{hasPicture ? 'The picture stays. ' : ''}Others will see that you edited it.</p>
          {save.isError && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{save.error.message}</p>}
          {support && <div className="mt-3"><SupportPanel onClose={() => setSupport(false)} /></div>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
            <button type="submit" disabled={!ready} className="btn-primary">{save.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}{save.isPending ? 'Checking…' : 'Save'}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function DeleteDialog({ message, what, parentId, onClose }) {
  const remove = useDeleteMessage(message, parentId);
  const toast = useToast();
  // A promise, because this dialog goes away together with the message.
  const confirm = () => remove.mutateAsync().then(() => toast.success(`Your ${what} is deleted.`), (err) => toast.error(err.message));
  return (
    <Dialog title={`Delete your ${what}?`} onClose={onClose}>
      <p>{parentId ? '' : 'Its comments go with it. '}This can't be undone.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
        <button type="button" disabled={remove.isPending} onClick={confirm} className="btn-danger">Delete</button>
      </div>
    </Dialog>
  );
}

/** Edit and delete, in place of the report button, for whoever wrote it. `parentId` makes it a comment. */
export function OwnActions({ message, parentId = null }) {
  const [open, setOpen] = useState(null); // 'edit' | 'delete'
  const what = parentId ? 'comment' : 'message';
  const button = 'grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken';
  const icon = parentId ? 'size-3.5' : 'size-4';
  const close = () => setOpen(null);
  return (
    <>
      {!message.game && <button type="button" onClick={() => setOpen('edit')} aria-label={`Edit your ${what}`} title="Edit" className={`${button} hover:text-ink`}><Pencil className={icon} aria-hidden /></button>}
      <button type="button" onClick={() => setOpen('delete')} aria-label={`Delete your ${what}`} title="Delete" className={`${button} hover:text-danger`}><Trash2 className={icon} aria-hidden /></button>
      {open === 'edit' && <EditDialog message={message} what={what} onClose={close} />}
      {open === 'delete' && <DeleteDialog message={message} what={what} parentId={parentId} onClose={close} />}
    </>
  );
}
