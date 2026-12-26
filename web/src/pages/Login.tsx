import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, useBusy, type User } from '../api';
import { ROLE_INFO } from '../../../shared/permissions.js';
import { roleTitle } from '../format';
import { Title } from '../InfoMark';
import { picture, useTheme } from '../theme';
import { Avatar, Brand, Field } from '../ui';

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [options, setOptions] = useState<{ quick: boolean; accounts: User[] }>();
  const theme = useTheme();
  const navigate = useNavigate();
  const [failure, setFailure] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, start] = useBusy();
  useEffect(() => {
    api('GET', '/auth/options').then(setOptions, (e) => setFailure(e.message));
  }, []);
  const enter = (path: string, body: unknown) => start(async () => {
    setFailure('');
    try {
      await api('POST', path, body);
      if (location.pathname === '/login') navigate('/dashboard', { replace: true });
      await onDone();
    } catch (e) {
      setFailure((e as Error).message);
    }
  });
  const error = failure;
  const form = (
    <form onSubmit={(e) => { e.preventDefault(); enter('/auth/login', { email, password }); }}>
      <Field label="Email"><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <button className="solid" disabled={busy}>Sign in</button>
    </form>
  );
  return (
    <main className="login">
      <img src={picture('gate', theme)} alt="" />
      <Link to="/" className="brand"><Brand /></Link>
      <section>
        <Title about="login">Sign in</Title>
        <p className="quiet">{options?.quick ? 'Choose an account. The desk lead can do every step.' : 'Use the account that your team gave you.'}</p>
        {error && <p className="notice" role="alert">{error}</p>}
        {!options && !error && <p className="quiet loading" role="status">Starting. The first time takes a few seconds</p>}
        {options?.quick && (
          <>
            <ul className="roles">
              {options.accounts.map((a) => (
                <li key={a.email}>
                  <button type="button" disabled={busy} onClick={() => enter('/auth/quick', { email: a.email })}>
                    <Avatar name={a.name} />
                    <span><b>{roleTitle(a.role)}</b><small>{a.name}. {ROLE_INFO[a.role].job}</small></span>
                  </button>
                </li>
              ))}
            </ul>
            <details><summary>Use an email and password</summary>{form}</details>
          </>
        )}
        {options && !options.quick && form}
        <p className="fine">Synthetic data, illustrative scenario. The operator, aircraft, parts and suppliers are fictional. This is not a maintenance or airworthiness system.</p>
      </section>
    </main>
  );
}
