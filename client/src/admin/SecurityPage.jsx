import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../hooks/useToast.jsx';
import { adminApi } from './api.js';
import { PageHeader } from './ui.jsx';

const Problem = ({ of }) => of.isError && <p role="alert" className="text-sm text-danger">{of.error.message}</p>;

export function CodeField({ value, onChange, label = '6-digit code', ...props }) {
  return (
    <label className="block text-sm font-medium">{label}
      <input required autoComplete="one-time-code" maxLength={40} value={value} onChange={(e) => onChange(e.target.value)} className="field mt-1 tabular-nums" {...props} />
    </label>
  );
}

const PasswordField = ({ value, onChange }) => (
  <label className="block text-sm font-medium">Your password
    <input type="password" required autoComplete="current-password" value={value} onChange={(e) => onChange(e.target.value)} className="field mt-1" />
  </label>
);

function TurnOn() {
  const client = useQueryClient();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const begin = useMutation({ mutationFn: adminApi.beginTwoStep, onSuccess: () => setPassword('') });
  const enable = useMutation({ mutationFn: adminApi.enableTwoStep });
  const on = enable.isSuccess;
  // Leaving without pressing the button below must also tell the other pages that codes are on.
  useEffect(() => (on ? () => void client.invalidateQueries({ queryKey: ['admin', 'me'] }) : undefined), [on, client]);

  if (on)
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Save these recovery codes</h2>
        <p>Phone codes are on. If you lose your phone, each of these lets you sign in once. They won't be shown again, so print them or keep them in a password manager.</p>
        <ul aria-label="Recovery codes" className="grid gap-2 rounded-xl bg-sunken p-4 font-mono sm:grid-cols-2">
          {enable.data.recoveryCodes.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <button type="button" className="btn-primary" onClick={() => client.invalidateQueries({ queryKey: ['admin', 'me'] })}>I've saved them</button>
      </div>
    );

  if (begin.isSuccess)
    return (
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), enable.mutate(code))}>
        <h2 className="text-lg font-semibold">Scan this with your phone</h2>
        <p>Open an authenticator app, such as Google Authenticator or Microsoft Authenticator, add an account, and scan:</p>
        <img src={begin.data.qr} alt="QR code for your authenticator app" className="size-56 rounded-xl border border-line" />
        <p className="text-sm text-muted">Can't scan it? Type this key instead: <span className="font-mono wrap-anywhere text-ink">{begin.data.key.match(/.{1,4}/g).join(' ')}</span></p>
        <CodeField value={code} onChange={setCode} label="The 6-digit code the app shows" inputMode="numeric" />
        <Problem of={enable} />
        <button type="submit" disabled={enable.isPending} className="btn-primary">{enable.isPending ? 'Checking…' : 'Turn on'}</button>
      </form>
    );

  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), begin.mutate(password))}>
      <h2 className="text-lg font-semibold">Sign in with a code from your phone</h2>
      <p>After your password, you'll also enter a 6-digit code from your phone. Someone who learns your password then still can't get in.</p>
      <PasswordField value={password} onChange={setPassword} />
      <Problem of={begin} />
      <button type="submit" disabled={begin.isPending} className="btn-primary">{begin.isPending ? 'One moment…' : 'Set up'}</button>
    </form>
  );
}

function TurnOff() {
  const client = useQueryClient();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const disable = useMutation({
    mutationFn: adminApi.disableTwoStep,
    onSuccess: () => {
      toast.success('Phone codes are off.');
      client.invalidateQueries({ queryKey: ['admin', 'me'] });
    },
  });
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), disable.mutate({ password, code }))}>
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-5 text-accent" aria-hidden /> Phone codes are on</h2>
      <p>To move to a new phone or get new recovery codes, turn them off here and set them up again.</p>
      <PasswordField value={password} onChange={setPassword} />
      <CodeField value={code} onChange={setCode} label="Code from your phone, or a recovery code" />
      <Problem of={disable} />
      <button type="submit" disabled={disable.isPending} className="btn-danger">Turn off phone codes</button>
    </form>
  );
}

export function SecurityPage({ admin }) {
  return (
    <>
      <PageHeader title="Security" />
      <section className="card max-w-xl p-6">{admin.twoStep ? <TurnOff /> : <TurnOn />}</section>
    </>
  );
}
