import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { REPORT_REASONS } from '../constants.js';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';
import { Dialog } from './Dialog.jsx';

/** Reports a message, or a person when given a `username`. With a `chatId`, the chat can be included. */
export function ReportDialog({ messageId, username, chatId, onClose }) {
  const [reason, setReason] = useState(null);
  const [withChat, setWithChat] = useState(true);
  const toast = useToast();
  const report = useMutation({
    mutationFn: () => (username ? api.reportPerson(username, reason, withChat ? chatId : null) : api.report(messageId, reason)),
    onSuccess: () => {
      toast.success('Thank you. We will take a look.');
      onClose();
    },
    onError: (err) => {
      if (err.code !== 'ALREADY_REPORTED') return;
      toast.success(err.message);
      onClose();
    },
  });
  return (
    <Dialog title={username ? `What's wrong with ${username}?` : "What's wrong with this message?"} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), report.mutate())}>
        <fieldset className="space-y-0.5">
          <legend className="sr-only">Reason</legend>
          {REPORT_REASONS.map(({ value, label }) => (
            <label key={value} className="flex min-h-11 items-center gap-3 rounded-xl px-3 hover:bg-sunken has-checked:bg-accent-soft">
              <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} className="size-4 accent-accent" />
              {label}
            </label>
          ))}
        </fieldset>
        {chatId && (
          <label className="mt-3 flex items-start gap-3 border-t border-line px-3 pt-4 text-sm">
            <input type="checkbox" checked={withChat} onChange={(e) => setWithChat(e.target.checked)} className="mt-0.5 size-4 accent-accent" />
            <span>Include the last 20 messages of our chat. Without them, we can't read what was said.</span>
          </label>
        )}
        {report.isError && report.error.code !== 'ALREADY_REPORTED' && <p role="alert" className="mt-3 text-sm text-danger">{report.error.message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
          <button type="submit" disabled={!reason || report.isPending} className="btn-primary">{report.isPending ? 'Sending…' : username ? 'Report' : 'Report message'}</button>
        </div>
      </form>
    </Dialog>
  );
}
