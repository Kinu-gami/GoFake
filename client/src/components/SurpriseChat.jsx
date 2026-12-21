import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Shuffle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../services/api.js';
import { Dialog } from './Dialog.jsx';
import { Face, randomFace } from './Face.jsx';

const EVERY = 3_000; // while the dialog is open, a match is found within seconds
const STATUS = ['surprise-status'];

const fakes = (n) => `${n} ${n === 1 ? 'fake' : 'fakes'}`;

/** Who is here now, and the line for a surprise chat. Asked again now and then. */
export const useSurpriseStatus = () => useQuery({ queryKey: STATUS, queryFn: api.surpriseStatus, refetchInterval: 20_000 });

/** Looks for someone in line. Nobody there: we stay in line for a day, also after the dialog closes. */
function Waiting({ onClose }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [face, setFace] = useState(randomFace);
  const search = useQuery({
    queryKey: ['surprise'],
    queryFn: api.surpriseChat,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: ({ state }) => (state.data?.chatId || state.status === 'error' ? false : EVERY),
  });
  const chatId = search.data?.chatId;
  const inLine = search.data && !chatId;
  useEffect(() => {
    if (!chatId) return;
    client.invalidateQueries({ queryKey: ['chats'] });
    client.invalidateQueries({ queryKey: STATUS });
    onClose();
    navigate(`/chats/${chatId}`);
  }, [chatId, client, navigate, onClose]);
  useEffect(() => {
    const timer = setInterval(() => setFace(randomFace()), 900);
    return () => clearInterval(timer);
  }, []);
  const close = () => (client.invalidateQueries({ queryKey: STATUS }), onClose());
  async function leave() {
    await api.stopWaiting().catch(() => {});
    close();
  }
  return (
    <Dialog title="Surprise chat" onClose={close}>
      {search.isError ? <p role="alert">{search.error.message}</p> : (
        <div className="text-center">
          <Face avatar={face} cutout className="mx-auto my-3 size-32 animate-bob" />
          <p role="status" className="text-lg">{inLine ? "Nobody's free right now, so you're in line." : 'Finding a fake who wants to talk…'}</p>
          {inLine && <p className="mt-2 text-muted">For the next 24 hours, the next fake who presses Surprise me meets you. You can close this: we'll let you know.</p>}
        </div>
      )}
      <div className="mt-5 flex gap-2">
        {inLine && <button type="button" onClick={leave} className="btn-quiet flex-1">Leave the line</button>}
        <button type="button" onClick={close} className={`${inLine ? 'btn-primary' : 'btn-quiet'} flex-1`}>{inLine ? 'OK' : 'Close'}</button>
      </div>
    </Dialog>
  );
}

/** "3 fakes around now", and whether someone is in line for a surprise chat. */
export function SurpriseStatus() {
  const { data } = useSurpriseStatus();
  const client = useQueryClient();
  if (!data) return null;
  const leave = () => api.stopWaiting().then(() => client.invalidateQueries({ queryKey: STATUS }), () => {});
  return (
    <p className="px-5 pb-2 text-sm text-muted">
      <span className={`mr-1.5 inline-block size-2 rounded-full align-middle ${data.around ? 'animate-pulse bg-emerald-500' : 'bg-current opacity-40'}`} aria-hidden />
      {data.around ? `${fakes(data.around)} around now` : 'Nobody else is around right now'}
      {data.waiting > 0 && <strong className="text-ink">, {fakes(data.waiting)} waiting for a surprise chat</strong>}.
      {data.inLine && <> You're in line. <button type="button" onClick={leave} className="link">Leave the line</button></>}
    </p>
  );
}

export function SurpriseChat({ className = 'btn-primary' }) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Chat with a random fake who also wants to talk" className={className}><Shuffle className="size-3.5" aria-hidden /> Surprise me</button>
      {open && <Waiting onClose={close} />}
    </>
  );
}
