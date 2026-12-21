import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PasswordField } from '../components/PasswordField.jsx';
import { useWear } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';

export default function ComeBack() {
  useTitle('Come back');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [byCode, setByCode] = useState(false);
  const navigate = useNavigate();
  const { state } = useLocation(); // { next } from an invite
  const toast = useToast();
  const wear = useWear();
  const enter = useMutation({
    mutationFn: () => api.comeBack(byCode ? { code } : { username: username.trim(), password }),
    onSuccess: ({ profile }) => {
      wear(profile);
      if (byCode) toast.success('You are back. Pick a new password, so you can use that next time.');
      navigate(byCode ? '/me' : state?.next ?? '/', { replace: true, state: { password: byCode } });
    },
  });
  const filled = byCode ? code.trim() : username.trim() && password;
  return (
    <form onSubmit={(e) => (e.preventDefault(), enter.mutate())} className="card mx-auto max-w-lg p-6 sm:p-10">
      <h1 className="mb-6 text-4xl">Welcome back, whoever you are</h1>
      {byCode ? (
        <label className="block font-semibold">Your secret code
          <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck="false" maxLength={60} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" className="field mt-1.5 font-mono uppercase" />
        </label>
      ) : (
        <div className="space-y-4">
          <label className="block font-semibold">Name
            <input name="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" dir="auto" className="field mt-1.5" />
          </label>
          <PasswordField value={password} onChange={setPassword} />
        </div>
      )}
      {enter.isError && <p role="alert" className="mt-3 text-danger">{enter.error.message}</p>}
      <button type="submit" disabled={!filled || enter.isPending} className="btn-primary mt-5 min-h-12 w-full text-base">{enter.isPending ? 'Looking…' : 'Put my mask on'}</button>
      <button type="button" onClick={() => (setByCode(!byCode), enter.reset())} className="link mt-5 block">{byCode ? 'Use my name and password' : 'Forgot your password, or never made one?'}</button>
      <p className="mt-3 text-sm text-muted">{byCode
        ? <>Still signed in on another phone or computer? Open "Change my fake" there, and set a password. Without that, the password or the code, we can't tell that a fake is yours. You can always <Link to="/go-fake" className="link text-ink">make another one</Link>.</>
        : <>New here? <Link to="/go-fake" className="link text-ink">Make a fake</Link></>}
      </p>
    </form>
  );
}
