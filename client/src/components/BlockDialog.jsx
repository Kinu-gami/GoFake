import { useBlock } from '../hooks/usePeople.js';
import { Dialog } from './Dialog.jsx';

export function BlockDialog({ username, onClose, onBlocked }) {
  const block = useBlock();
  const confirm = () =>
    block.mutate({ username, block: true }, {
      onSuccess: () => {
        onClose();
        onBlocked?.();
      },
    });
  return (
    <Dialog title={`Block ${username}?`} onClose={onClose}>
      <p>You won't see their messages, and your chat leaves your list. They can't find you or write to you. You can undo this under "Change my fake".</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
        <button type="button" disabled={block.isPending} onClick={confirm} className="btn-danger">Block</button>
      </div>
    </Dialog>
  );
}
