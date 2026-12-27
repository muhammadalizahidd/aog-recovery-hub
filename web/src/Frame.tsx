import { useEffect, useRef } from 'react';
import { Smartphone } from 'lucide-react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { AccountMenu } from './AccountMenu';
import { useHub } from './api';
import { Board } from './pages/Board';
import { Dashboard } from './pages/Dashboard';
import { Guide } from './pages/Guide';
import { Incident, NewIncident } from './pages/Incident';
import { Parts } from './pages/Parts';
import { Setup } from './pages/Setup';
import { ThemeMenu } from './ThemeMenu';
import { Brand } from './ui';

/** The app after signing in: the bar, the pages and the footer. */
export default function Frame({ signOut }: { signOut: () => void }) {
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
        <Link to="/mobile" className="button to-mobile" title="Mobile view"><Smartphone aria-hidden="true" />Mobile view</Link>
        <ThemeMenu />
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
