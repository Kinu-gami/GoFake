import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Portrait } from '../components/Portrait.jsx';
import { useMe } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';
import { api } from '../services/api.js';

/** Where an invite link leads: make a fake if need be, then straight into a chat with whoever sent it. */
export default function Invite() {
  useTitle('You are invited');
  const { token } = useParams();
  const navigate = useNavigate();
  const { profile } = useMe();
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => api.invite(token), retry: false });
  const join = useMutation({ mutationFn: () => api.acceptInvite(token), onSuccess: ({ chatId }) => navigate(`/chats/${chatId}`, { replace: true }) });
  const here = { next: `/i/${token}` };

  if (invite.isPending || profile === undefined) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (invite.isError)
    return (
      <section className="card mx-auto max-w-lg p-6 text-center sm:p-10">
        <h1 className="text-4xl">This invite has run out</h1>
        <p className="mt-3">{invite.error.message}</p>
        <Link to="/" className="btn-primary mt-6">Look around GoFake</Link>
      </section>
    );
  const { from, isMine } = invite.data;
  if (isMine) return <Navigate to="/chats" replace />;
  return (
    <section className="card mx-auto max-w-lg p-6 text-center sm:p-10">
      <Portrait fake={from} className="mx-auto size-32" />
      <h1 className="mt-5 text-4xl wrap-anywhere">{from.username} wants to fake-chat with you</h1>
      {profile ? (
        <>
          <p className="mt-3">You'll talk as <strong className="wrap-anywhere">{profile.username}</strong>.</p>
          {join.isError && <p role="alert" className="mt-4 text-danger">{join.error.message}</p>}
          <button type="button" disabled={join.isPending} onClick={() => join.mutate()} className="btn-primary mt-6 min-h-12 w-full text-base">Start chatting</button>
        </>
      ) : (
        <>
          <p className="mt-3">On GoFake everyone wears a made-up character. Make yours first: it takes a minute, and your friend won't know who it is unless you tell them.</p>
          <Link to="/go-fake" state={here} className="btn-primary mt-6 min-h-12 w-full text-base">Make my fake</Link>
          <Link to="/come-back" state={here} className="link mt-4 inline-block">I already have one</Link>
        </>
      )}
    </section>
  );
}
