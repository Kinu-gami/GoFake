import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Captcha } from '../components/Captcha.jsx';
import { randomFace } from '../components/Face.jsx';
import { FakeForm } from '../components/FakeForm.jsx';
import { longEnough, PasswordField } from '../components/PasswordField.jsx';
import { Portrait } from '../components/Portrait.jsx';
import { SecretCode } from '../components/SecretCode.jsx';
import { useMe, useWear } from '../hooks/usePeople.js';
import { useConfig } from '../hooks/useSite.js';
import { useTitle } from '../hooks/useTitle.js';
import { api } from '../services/api.js';
import { suggestDescription, suggestLocation, suggestName } from '../utils/names.js';

export default function GoFake() {
  useTitle('Go fake');
  const { state } = useLocation(); // { avatar } from the crowd, { next } from where someone wanted to go
  const navigate = useNavigate();
  const { profile } = useMe();
  const wear = useWear();
  const { captchaSiteKey } = useConfig();
  const [start] = useState(() => ({ username: suggestName(), description: suggestDescription(), location: suggestLocation(), avatar: state?.avatar ?? randomFace() }));
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const [captcha, setCaptcha] = useState({ needed: false, token: null });
  const create = useMutation({
    mutationFn: (fake) => api.goFake({ ...fake, password, adult, ...(captcha.token && { captchaToken: captcha.token }) }),
    onSuccess: (made) => wear(made.profile),
    // A token works once, so any failure needs a fresh one.
    onError: (err) => (err.code === 'CAPTCHA_REQUIRED' || captcha.needed) && setCaptcha({ needed: true, token: null }),
  });

  if (create.isSuccess) {
    const { profile: made, code } = create.data;
    return (
      <section className="card mx-auto max-w-xl p-6 text-center sm:p-10">
        <Portrait fake={made} className="mx-auto size-32" />
        <h1 className="mt-5 text-4xl wrap-anywhere">Hello, {made.username}</h1>
        <p className="mt-3 mb-5">Your name and password bring you back here. This secret code does too, if you ever forget the password. Keep it somewhere: we show it only once.</p>
        <SecretCode code={code} username={made.username} />
        <button type="button" onClick={() => navigate(state?.next ?? '/', { replace: true })} className="btn-primary mt-6 min-h-12 w-full text-base">I saved it</button>
      </section>
    );
  }
  if (profile && !create.isPending) return <Navigate to={`/u/${profile.username}`} replace />;
  return (
    <>
      <h1 className="text-5xl sm:text-6xl">Who are you today?</h1>
      <p className="mt-2 mb-6 text-lg">Nothing here has to be true. <Link to="/come-back" className="link">I already have a fake</Link></p>
      <FakeForm start={start} action="Go fake" busyLabel="Putting the mask on…" busy={create.isPending} error={create.error?.code !== 'CAPTCHA_REQUIRED' && create.error} send={create.mutate} ready={adult && longEnough(password) && (!captcha.needed || Boolean(captcha.token))}>
        <PasswordField value={password} onChange={setPassword} isNew />
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-1 size-5 shrink-0 accent-accent" />
          <span>I'm 18 or older, I won't pretend to be a real person, and I'll follow the <Link to="/guidelines" target="_blank" className="link">rules</Link>.</span>
        </label>
        {captcha.needed && captchaSiteKey && <Captcha key={create.submittedAt} siteKey={captchaSiteKey} onToken={(token) => setCaptcha({ needed: true, token })} onError={() => {}} />}
      </FakeForm>
    </>
  );
}
