import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localFetch } from '#backend';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import '@fontsource-variable/mona-sans/wdth.css';
import './styles.css';
import './workspace.css';
import { ApiError, HubContext, api, settled, useHub, type State } from './api';
import { Brand, Loading } from './ui';
import { Landing } from './landing/Landing';
import { AccountMenu } from './AccountMenu';
import { Login } from './pages/Login';
import { Board } from './pages/Board';
import { Parts } from './pages/Parts';
import { Incident, NewIncident } from './pages/Incident';
import { Guide } from './pages/Guide';
import { Dashboard } from './pages/Dashboard';
import { Setup } from './pages/Setup';

function App() {
  const [state, setState] = useState<State | null>();
  const [failed, setFailed] = useState<Error>();
  const [note, setNote] = useState<{ text: string; bad?: boolean; id: number }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const signedIn = Boolean(state);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    try {
      const next = await api<State>('GET', '/state');
      setFailed(undefined);
      wasIn.set(true);
      setState((old) => (old && JSON.stringify(old) === JSON.stringify(next) ? old : next));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { wasIn.set(false); setState(null); }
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

  const hub = useMemo(() => state && {
    state, refresh, say, accountOpen, setAccountOpen,
    run: async <T,>(work: () => Promise<T>, done?: string) => {
      try {
        const result = await work();
        await refresh();
        await settled();
        if (done) say(done);
        return result;
      } catch (e) {
        say((e as Error).message, true);
        await refresh();
        return undefined;
      }
    },
    switchTo: async (email: string) => {
      try {
        await api('POST', '/auth/quick', { email });
        await refresh();
        return true;
      } catch (e) {
        say((e as Error).message, true);
        return false;
      }
    },
  }, [state, refresh, say, accountOpen]);

  // Visitors see the front page at once, before the server has answered.
  if (!hub && pathname === '/' && (state === null || !wasIn.get())) return <Landing />;
  if (state === undefined) return <main className="page"><Loading error={failed} text={localFetch ? 'Starting. The first time takes a few seconds.' : undefined} /></main>;
  if (!hub) return <Login onDone={refresh} />;
  return (
    <HubContext value={hub}>
      <Frame signOut={() => api('POST', '/auth/logout').finally(async () => { navigate('/'); await refresh(); })} />
      <div className="toasts" role="status" aria-live="polite">
        {failed && <p className="toast bad">{failed.message}</p>}
        {note && <p key={note.id} className={`toast${note.bad ? ' bad' : ''}`}>{note.text}</p>}
      </div>
    </HubContext>
  );
}

/** Remembers in this tab that somebody is signed in, so that a reload does not flash the front page. */
const wasIn = {
  get: () => { try { return sessionStorage.getItem('aog-in') === '1'; } catch { return false; } },
  set: (on: boolean) => { try { if (on) sessionStorage.setItem('aog-in', '1'); else sessionStorage.removeItem('aog-in'); } catch { /* storage is blocked */ } },
};

function Frame({ signOut }: { signOut: () => void }) {
  const hub = useHub();
  const { pathname } = useLocation();
  // The steps of one incident count as the same place.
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
  }, [place]);
  const links = (
    <>
      <NavLink to="/dashboard">Dashboard</NavLink>
      <NavLink to="/" end className={({ isActive }) => (isActive || /^\/(incidents|new)/.test(pathname) ? 'active' : '')}>Aircraft</NavLink>
      <NavLink to="/parts">Parts</NavLink>
      <NavLink to="/setup">Setup</NavLink>
      <NavLink to="/guide">Help</NavLink>
    </>
  );
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <NavLink to="/dashboard" className="brand"><Brand /></NavLink>
        <nav className="main-nav" aria-label="Main">{links}</nav>
        <AccountMenu signOut={signOut} />
      </header>
      {/* On phones the links sit under the bar and scroll away with the page. */}
      <nav className="main-nav phone" aria-label="Main">{links}</nav>
      <main id="main" className="page" ref={main} tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Board />} />
          <Route path="/new" element={<NewIncident />} />
          <Route path="/parts" element={<Parts />} />
          <Route path="/incidents/:id/:step?" element={<Incident />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/summary" element={<Navigate to="/dashboard" replace />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="foot">
        Synthetic data, illustrative scenario. Every aircraft, part, company and message is fictional. Nothing here establishes parts eligibility, conformity or airworthiness.{hub.state.storage === 'browser' && ' Your changes are saved in this browser.'}
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
