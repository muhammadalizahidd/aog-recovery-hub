import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, useBusy, type User } from '../api';
import { ROLE_INFO } from '../../../shared/permissions.js';
import { roleTitle } from '../format';
import { openStory } from '../story';
import { Avatar, Field, PLANE } from '../ui';

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [options, setOptions] = useState<{ demo: boolean; accounts: User[] }>();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, start] = useBusy();
  useEffect(() => {
    api('GET', '/auth/options').then(setOptions, (e) => setError(e.message));
  }, []);
  const enter = (path: string, body: unknown) => start(async () => {
    setError('');
    try {
      await api('POST', path, body);
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  });
  const form = (
    <form onSubmit={(e) => { e.preventDefault(); enter('/auth/login', { email, password }); }}>
      <Field label="Email"><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <button className="solid" disabled={busy}>Sign in</button>
    </form>
  );
  return (
    <main className="login">
      <Apron />
      <section>
        <h1>Get a grounded aircraft flying again</h1>
        <p className="lead">AOG means "aircraft on ground": it has a fault and cannot fly until it is fixed. In this demo, four people work together to find the part, choose a supplier and return it to service.</p>
        {error && <p className="notice" role="alert">{error}</p>}
        {options?.demo && (
          <>
            <button type="button" className="solid big" disabled={busy} onClick={() => start(async () => {
              setError('');
              try {
                await openStory();
                navigate('/new?sample=1', { replace: true });
                await onDone();
              } catch (e) {
                setError((e as Error).message);
              }
            })}>Start the guided story</button>
            <h2>Or sign in as</h2>
            <ul className="roles">
              {options.accounts.map((a) => (
                <li key={a.role}>
                  <button type="button" disabled={busy} onClick={() => enter('/auth/demo', { role: a.role })}>
                    <Avatar name={a.name} />
                    <span><b>{roleTitle(a.role)}</b><small>{ROLE_INFO[a.role].job}</small></span>
                  </button>
                </li>
              ))}
            </ul>
            <details><summary>Use an email and password</summary>{form}</details>
          </>
        )}
        {options && !options.demo && form}
        <p className="fine">Synthetic data, illustrative scenario. The operator, aircraft, parts and suppliers are fictional. This is not a maintenance or airworthiness system.</p>
      </section>
    </main>
  );
}

/** A stand seen from above: lead-in line, stop bar, hold-short marking, parked aircraft. */
function Apron() {
  return (
    <svg className="apron" viewBox="0 0 900 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="tar" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e9f3ed" /><stop offset="1" stopColor="#c6ded1" /></linearGradient>
        <linearGradient id="skin" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" /><stop offset=".5" stopColor="#fafcfb" /><stop offset="1" stopColor="#d3e0d9" /></linearGradient>
      </defs>
      <rect width="900" height="1000" fill="url(#tar)" />
      <g stroke="#fff" strokeOpacity=".75" strokeWidth="3"><path d="M0 250H900M0 500H900M0 750H900M225 0V1000M450 0V1000M675 0V1000" /></g>
      <g fill="none" strokeLinecap="butt">
        <path d="M-20 900H250C400 900 470 830 470 690V120" stroke="#14493a" strokeWidth="26" />
        <path d="M-20 900H250C400 900 470 830 470 690V120" stroke="#f2b632" strokeWidth="13" />
        <path d="M350 120H590" stroke="#14493a" strokeWidth="26" /><path d="M350 120H590" stroke="#f2b632" strokeWidth="13" />
        <path d="M120 800V1000M142 800V1000" stroke="#f2b632" strokeWidth="9" /><path d="M164 800V1000M186 800V1000" stroke="#f2b632" strokeWidth="9" strokeDasharray="24 16" />
        <path d="M60 60V700M840 60V700" stroke="#14493a" strokeWidth="8" />
      </g>
      <text x="640" y="205" fill="#14493a" fontFamily="'Inter Variable',sans-serif" fontWeight="700" fontSize="104">14</text>
      <g transform="translate(496 456) rotate(-90) scale(6.300) translate(-50 -50)">
        <path d={PLANE} fill="#14493a" opacity=".2" />
      </g>
      <g transform="translate(470 430) rotate(-90) scale(6.300) translate(-50 -50)">
        <g fill="#a9c4b6"><rect x="46" y="25" width="13" height="5.500" rx="2.500" /><rect x="46" y="69.500" width="13" height="5.500" rx="2.500" /></g>
        <path d={PLANE} fill="url(#skin)" />
        <path d="M88 47.200L91 48V52L88 52.800Z" fill="#14493a" />
        <path d="M5 50H26" stroke="#f2b632" strokeWidth="2.200" />
        <path d="M44 45L33 18M44 55L33 82" stroke="#a9c4b6" strokeWidth=".5" />
      </g>
    </svg>
  );
}
