import { useMutation } from '@tanstack/react-query';
import { Check, Copy, Share2, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';
import { Dialog } from './Dialog.jsx';

function InviteDialog({ onClose }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const { mutate, data, error, isError } = useMutation({ mutationFn: api.makeInvite });
  useEffect(() => mutate(), [mutate]);
  const link = data && `${window.location.origin}/i/${data.token}`;
  const text = 'Come and fake-chat with me on GoFake. Nobody here is who they say they are.';
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      toast.error("Copying didn't work. Select the link and copy it yourself.");
    }
  }
  return (
    <Dialog title="Fake-chat a friend" onClose={onClose}>
      <p>Send this link to a friend. Once they open it and make a fake, you two are in a chat, no waiting.</p>
      {isError ? <p role="alert" className="mt-4 text-danger">{error.message}</p> : (
        <>
          <input readOnly value={link ?? 'Making your link…'} aria-label="Your invite link" onFocus={(e) => e.target.select()} className="field mt-4 font-mono text-sm" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!link} onClick={copy} className="btn-primary">{copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? 'Copied' : 'Copy link'}</button>
            {link && navigator.share && <button type="button" onClick={() => navigator.share({ title: 'GoFake', text, url: link }).catch(() => {})} className="btn-quiet"><Share2 className="size-4" aria-hidden /> Share</button>}
          </div>
          <p className="mt-4 text-sm text-muted">It works for 7 days, for anyone who has it, so send it only to people you'd like to talk to.</p>
        </>
      )}
    </Dialog>
  );
}

export function InviteFriend() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Fake-chat a friend" title="Fake-chat a friend" className="btn-quiet min-h-8 min-w-8 gap-1.5 px-3 text-xs md:px-0"><UserPlus className="size-3.5" aria-hidden /><span className="md:hidden">Invite</span></button>
      {open && <InviteDialog onClose={() => setOpen(false)} />}
    </>
  );
}
