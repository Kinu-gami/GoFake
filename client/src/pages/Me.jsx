import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Dialog } from '../components/Dialog.jsx';
import { FakeForm } from '../components/FakeForm.jsx';
import { longEnough, PasswordField } from '../components/PasswordField.jsx';
import { SecretCode } from '../components/SecretCode.jsx';
import { useBlock, useMe, useWear } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';

const Section = ({ title, children }) => <section className="card p-5 sm:p-6"><h2 className="mb-2 text-xl">{title}</h2>{children}</section>;

function Blocked() {
  const blocked = useQuery({ queryKey: ['blocked'], queryFn: api.blocked });
  const block = useBlock();
  return (
    <Section title="Blocked people">
      {blocked.data?.length > 0 ? (
        <ul className="divide-y divide-line">
          {blocked.data.map(({ id, username }) => (
            <li key={id} className="flex items-center justify-between gap-3 py-2">
              <span className="truncate font-semibold" dir="auto">{username}</span>
              <button type="button" onClick={() => block.mutate({ username, block: false })} disabled={block.isPending} aria-label={`Unblock ${username}`} className="btn-quiet">Unblock</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{blocked.isPending ? 'Loading…' : blocked.isError ? blocked.error.message : "You haven't blocked anyone."}</p>}
    </Section>
  );
}

function Password({ profile }) {
  const client = useQueryClient();
  const toast = useToast();
  const { state } = useLocation(); // { password: true } after coming back with the code
  const [open, setOpen] = useState(!profile.hasPassword || Boolean(state?.password));
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api.setPassword(password),
    onSuccess: () => {
      client.setQueryData(['me'], (me) => me?.profile && { ...me, profile: { ...me.profile, hasPassword: true } });
      setPassword('');
      setOpen(false);
      toast.success('Password saved.');
    },
  });
  return (
    <Section title="Password">
      <p className="mb-4 text-muted">{profile.hasPassword ? <>Come back on any device as <strong className="text-ink">{profile.username}</strong>, with your password.</> : "This fake has no password yet. Add one, so you can't lose it."}</p>
      {open ? (
        <form onSubmit={(e) => (e.preventDefault(), save.mutate())}>
          <input name="username" value={profile.username} readOnly hidden autoComplete="username" /> {/* tells a password manager whose it is */}
          <PasswordField label="New password" value={password} onChange={setPassword} isNew />
          {save.isError && <p role="alert" className="mt-2 text-danger">{save.error.message}</p>}
          <button type="submit" disabled={!longEnough(password) || save.isPending} className="btn-primary mt-4">Save password</button>
          {profile.hasPassword && <p className="mt-3 text-sm text-muted">Your other devices will be signed out.</p>}
        </form>
      ) : <button type="button" onClick={() => setOpen(true)} className="btn-quiet">Change password</button>}
    </Section>
  );
}

const ASK = {
  code: { title: () => 'Get a new code?', text: 'The old code stops working, and your other devices are signed out.', action: 'Get a new code' },
  out: { title: () => 'Sign out?', text: 'Your name and password bring you back.', action: 'Sign out' },
  lost: { title: () => 'Sign out without a password?', text: 'Only your secret code can bring you back then. If you lost it, this fake is gone for good. Add a password first.', action: 'Sign out anyway' },
  delete: { title: (name) => `Delete ${name}?`, text: "Your profile, messages and chats are deleted. This can't be undone.", action: 'Delete for good' },
};

export default function Me() {
  useTitle('Change my fake');
  const { profile } = useMe();
  const wear = useWear();
  const toast = useToast();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(null); // a key of ASK
  const onError = (err) => toast.error(err.message);
  const change = useMutation({
    mutationFn: api.changeFake,
    onSuccess: (saved) => {
      wear(saved);
      toast.success('New mask on.');
      navigate(`/u/${saved.username}`);
    },
  });
  const newCode = useMutation({ mutationFn: api.newCode, onSuccess: () => setAsking(null), onError });
  const leave = useMutation({
    mutationFn: (how) => (how === 'delete' ? api.deleteFake() : api.signOut()),
    onSuccess: () => wear(null),
    onError,
  });

  if (profile === undefined) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  // Home after signing out or deleting; anyone else without a fake came here to make one.
  if (!profile) return <Navigate to={leave.isIdle ? '/go-fake' : '/'} replace />;
  const ask = ASK[asking];
  return (
    <>
      <h1 className="mb-6 text-5xl">Change your fake</h1>
      <FakeForm start={profile} action="Save" busyLabel="Saving…" busy={change.isPending} error={change.error} send={change.mutate} />
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <Password profile={profile} />
        <Section title="Secret code">
          <p className="mb-4 text-muted">It brings you back if you forget your password. We keep only a scrambled copy, so we can't show the old one again.</p>
          {newCode.isSuccess ? <SecretCode code={newCode.data.code} username={profile.username} /> : <button type="button" onClick={() => setAsking('code')} className="btn-quiet">Get a new code</button>}
        </Section>
        <Blocked />
        <Section title="Take the mask off">
          <p className="mb-4 text-muted">Signing out keeps your fake. Deleting it removes everything it did.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAsking(profile.hasPassword ? 'out' : 'lost')} className="btn-quiet">Sign out</button>
            <button type="button" onClick={() => setAsking('delete')} className="btn-danger">Delete this fake</button>
          </div>
        </Section>
      </div>
      {ask && (
        <Dialog title={ask.title(profile.username)} onClose={() => setAsking(null)}>
          <p>{ask.text}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(null)} className="btn-quiet">Cancel</button>
            <button type="button" disabled={newCode.isPending || leave.isPending} onClick={() => (asking === 'code' ? newCode.mutate() : leave.mutate(asking))} className={['delete', 'lost'].includes(asking) ? 'btn-danger' : 'btn-primary'}>{ask.action}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
