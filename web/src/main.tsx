import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localFetch } from '#backend';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import '@fontsource-variable/inter';
import './styles.css';
import { ApiError, HubContext, api, useHub, type Role, type State } from './api';
import { Avatar, Loading, Plane } from './ui';
import { roleName } from './format';
import { AccountMenu } from './AccountMenu';
import { Presenter } from './Presenter';
import { Login } from './pages/Login';
import { Board } from './pages/Board';
import { Intake } from './pages/Intake';
import { Parts } from './pages/Parts';
import { Incident } from './pages/Incident';
import { Guide } from './pages/Guide';
import { Summary } from './pages/Summary';

function App() {
  const [state, setState] = useState<State | null>();
  const [failed, setFailed] = useState<Error>();
  const [note, setNote] = useState<{ text: string; bad?: boolean; id: number }>();
  const [turn, setTurn] = useState<{ role: Role; step: string; id: number }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const signedIn = Boolean(state);

  const refresh = useCallback(async () => {
    try {
      const next = await api<State>('GET', '/state');
      setFailed(undefined);
      setState((old) => (old && JSON.stringify(old) === JSON.stringify(next) ? old : next));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState(null);
      else setFailed(e as Error);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    if (!signedIn) return;
    // Picks up changes made in another window, and AI drafts that finish later.
    const t = setInterval(() => document.visibilityState === 'visible' && refresh(), 3000);
    return () => clearInterval(t);
  }, [signedIn, refresh]);

  const say = useCallback((text: string, bad?: boolean) => setNote({ text, bad, id: Date.now() }), []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(undefined), note.bad ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [note]);

  const handover = useCallback((role: Role | null, step = '') => setTurn(role ? { role, step, id: Date.now() } : undefined), []);
  useEffect(() => {
    if (!turn) return;
    const t = setTimeout(() => setTurn(undefined), 8000);
    return () => clearTimeout(t);
  }, [turn]);

  const hub = useMemo(() => state && {
    state, refresh, say, handover, accountOpen, setAccountOpen,
    run: async <T,>(work: () => Promise<T>, done?: string) => {
      try {
        const result = await work();
        await refresh();
        if (done) say(done);
        return result;
      } catch (e) {
        say((e as Error).message, true);
        await refresh();
        return undefined;
      }
    },
    switchTo: async (role: Role) => {
      try {
        await api('POST', '/auth/demo', { role });
        await refresh();
        setTurn(undefined);
        return true;
      } catch (e) {
        say((e as Error).message, true);
        return false;
      }
    },
  }, [state, refresh, say, handover, accountOpen]);

  if (state === undefined) return <main className="page"><Loading error={failed} text={localFetch ? 'Starting the demo. This takes a few seconds.' : undefined} /></main>;
  if (!hub) return <Login onDone={refresh} />;
  return (
    <HubContext value={hub}>
      <Frame signOut={() => api('POST', '/auth/logout').finally(refresh)} />
      <div className="toasts" role="status" aria-live="polite">
        {turn && turn.role === hub.state.user.role && (
          <div key={turn.id} className="handover">
            <Avatar name={hub.state.team[turn.role]} />
            <p><b>You are now {hub.state.team[turn.role]}, {roleName(turn.role)}</b>The demo changed the user because the next step is for this role: {turn.step}</p>
            <button type="button" className="plain" onClick={() => setTurn(undefined)}>Close</button>
          </div>
        )}
        {failed && <p className="toast bad">{failed.message}</p>}
        {note && <p key={note.id} className={`toast${note.bad ? ' bad' : ''}`}>{note.text}</p>}
      </div>
    </HubContext>
  );
}

function Frame({ signOut }: { signOut: () => void }) {
  const hub = useHub();
  const { pathname } = useLocation();
  // Tabs inside one incident count as the same place, so switching them keeps the scroll position.
  const place = pathname.split('/').slice(0, 3).join('/');
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (!first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
  }, [place]);
  // Screens fade in, so that a change of page is easy to follow.
  useEffect(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) main.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
  }, [pathname]);
  const links = (
    <>
      <NavLink to="/" end className={({ isActive }) => (isActive || /^\/(incidents|new)/.test(pathname) ? 'active' : '')}>Aircraft</NavLink>
      <NavLink to="/parts">Parts</NavLink>
      <NavLink to="/summary">Summary</NavLink>
      <NavLink to="/guide">How it works</NavLink>
    </>
  );
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <NavLink to="/" className="brand"><Plane />AOG Recovery</NavLink>
        <nav className="main-nav" aria-label="Main">{links}</nav>
        <AccountMenu signOut={signOut} />
      </header>
      {/* On phones the links sit under the bar and scroll away with the page. */}
      <nav className="main-nav phone" aria-label="Main">{links}</nav>
      <main id="main" className="page" ref={main} tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Board />} />
          <Route path="/new" element={<Intake />} />
          <Route path="/parts" element={<Parts />} />
          <Route path="/incidents/:id/*" element={<Incident />} />
          <Route path="/summary" element={<Summary />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className={hub.state.demo ? 'foot docked' : 'foot'}>
        Synthetic data, illustrative scenario. Every aircraft, part, company and message is fictional. Nothing here establishes parts eligibility, conformity or airworthiness.{hub.state.storage === 'memory' && ' Changes last until the app is stopped.'}{hub.state.storage === 'browser' && ' Changes stay in this browser tab.'}
      </footer>
      {hub.state.demo && <Presenter />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
