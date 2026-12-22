import { useChatChange } from '../hooks/usePeople.js';
import { Dialog } from './Dialog.jsx';

/** Asks first, then removes a chat for me. Deleting a request turns it down. */
export function DeleteChat({ chat, onClose, onDeleted }) {
  const change = useChatChange(chat.id);
  const name = chat.with.username;
  const confirm = () =>
    change.mutate('delete', {
      onSuccess: () => {
        onClose();
        onDeleted?.();
      },
    });
  return (
    <Dialog title={`Delete your chat with ${name}?`} onClose={onClose}>
      <p className="wrap-anywhere">{chat.state === 'ASKED_ME' ? `This turns down their request. We won't tell ${name}.` : `It disappears for you. ${name} keeps a copy until they delete it too.`}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-quiet">Cancel</button>
        <button type="button" disabled={change.isPending} onClick={confirm} className="btn-danger">Delete</button>
      </div>
    </Dialog>
  );
}
