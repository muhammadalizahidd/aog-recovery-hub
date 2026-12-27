import { StrictMode, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { localFetch } from '#backend';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation, useNavigate } from 'react-router';
import '@fontsource-variable/mona-sans/wdth.css';
import './styles.css';
import './workspace.css';
import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource/instrument-serif/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './navy-type.css';
import { ApiError, HubContext, api, settled, type State } from './api';
import { applyTheme } from './theme';
import { Loading } from './ui';
import { Landing } from './landing/Landing';
import { Login } from './pages/Login';
import { Mobile, inPhone } from './pages/Mobile';

// The front page and the sign-in page come first. Everything behind them is a separate download.
const loadFrame = () => import('./Frame');
const Frame = lazy(loadFrame);
/** Called when somebody is about to sign in, so that the wait is shorter. */
const warm = () => {
  loadFrame().catch(() => {});
  localFetch?.('/api/auth/options').catch(() => {});
};
// After a new release the files of the old one are gone, so a page that is still open has to load again.
addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('aog-reload'));
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem('aog-reload', String(Date.now()));
  location.reload();
});

function App() {
  const [state, setState] = useState<State | null>();
  const [failed, setFailed] = useState<Error>();
  const [note, setNote] = useState<{ text: string; bad?: boolean; id: number }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const signedIn = Boolean(state);
  const { pathname } = useLocation();
  const mobile = pathname === '/mobile';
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
  // In the build without a server, asking for data starts a database in the page. A visitor who only
  // looks at the front page never needs it. The mobile view asks for nothing: the app inside the phone does.
  const needed = !mobile && (!localFetch || pathname !== '/' || wasIn.before());
  useEffect(() => {
    if (needed) refresh();
    if (needed && pathname !== '/') loadFrame().catch(() => {});
  }, [needed, refresh]);
  useEffect(() => {
    if (!signedIn || mobile) return;
    // Picks up changes made in another window, and AI drafts that finish later.
    const t = setInterval(() => document.visibilityState === 'visible' && refresh(), 3000);
    return () => clearInterval(t);
  }, [signedIn, mobile, refresh]);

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

  if (mobile) return <Mobile />;
  // Visitors see the front page at once, before the server has answered.
  if (!hub && pathname === '/' && (state === null || !wasIn.get())) return <Landing onSignIn={warm} />;
  if (state === undefined && (pathname !== '/login' || wasIn.get())) return <main className="page"><Loading error={failed} text={localFetch ? 'Starting. The first time takes a few seconds.' : undefined} /></main>;
  if (!hub) return <Login onDone={refresh} />;
  return (
    <HubContext value={hub}>
      <Suspense fallback={<main className="page"><Loading /></main>}><Frame signOut={() => api('POST', '/auth/logout').finally(async () => { navigate('/'); await refresh(); })} /></Suspense>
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
  /** Somebody signed in with this browser, perhaps in another tab, and did not sign out. */
  before: () => { try { return wasIn.get() || localStorage.getItem('aog-in') === '1'; } catch { return false; } },
  set: (on: boolean) => {
    try {
      for (const store of [sessionStorage, localStorage]) if (on) store.setItem('aog-in', '1'); else store.removeItem('aog-in');
    } catch { /* storage is blocked */ }
  },
};

applyTheme();
document.documentElement.classList.toggle('in-phone', inPhone);
createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
