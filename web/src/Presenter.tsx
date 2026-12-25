import { useEffect, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { api, useHub } from './api';
import { clock, longDate } from './format';
import { useStory } from './story';
import { expectHandover, pilot } from './handover';
import { Stopped, runDemo } from './autopilot';

const CHAPTERS = [
  ['start', 'Before the fault'],
  ['quotes', 'Two replies are in'],
  ['decision', 'Choosing a supplier'],
  ['delay', 'Courier delay'],
  ['delivered', 'Part delivered'],
  ['closed', 'Incident closed'],
];

/** Controls for the simulated clock. Only present in demo mode. */
export function Presenter() {
  const hub = useHub();
  const { state, run, refresh, say } = hub;
  const [playing, setPlaying] = useState(false);
  const [jumping, setJumping] = useState(false);
  const [step, setStep] = useState<{ title: string; detail: string }>();
  const token = useRef(0);
  const latest = useRef(hub);
  latest.current = hub;
  const [more, setMore] = useState(false);
  const navigate = useNavigate();
  const story = useStory();
  const { pathname } = useLocation();
  const incident_id = Number(matchPath('/incidents/:id/*', pathname)?.params.id) || undefined;
  const focus = useRef(incident_id);
  focus.current = incident_id;

  useEffect(() => {
    if (!playing) return;
    let live = true;
    (async () => {
      while (live) {
        try {
          const r = await api('POST', '/sim/advance', { minutes: 5, stop: true, incident_id: focus.current });
          await refresh();
          if (r.stopped) {
            say(r.event ?? 'Something happened');
            setPlaying(false);
            return;
          }
        } catch (e) {
          say((e as Error).message, true);
          setPlaying(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 450));
      }
    })();
    return () => {
      live = false;
    };
  }, [playing, refresh, say]);

  useEffect(() => () => { token.current++; pilot.busy = false; }, []);
  const next = async () => {
    const mine = ++token.current;
    setStep({ title: 'Demo', detail: 'Starting' });
    pilot.busy = true;
    hub.handover(null);
    try {
      await runDemo({
        handover: hub.handover,
        go: navigate, role: () => latest.current.state.user.role, refresh, say,
        caption: (title, detail) => setStep({ title, detail }), stopped: () => token.current !== mine,
      });
    } catch (e) {
      if (!(e instanceof Stopped)) say((e as Error).message, true);
    } finally {
      if (token.current === mine) {
        pilot.busy = false;
        setStep(undefined);
      }
    }
  };
  const stop = () => { token.current++; pilot.busy = false; setStep(undefined); };

  const jump = async (chapter: string) => {
    setPlaying(false);
    setJumping(true);
    const r = await run(() => api('POST', '/sim/chapter', { chapter }));
    setJumping(false);
    if (r?.id) expectHandover(r.id);
    if (r) navigate(r.id ? `/incidents/${r.id}${['quotes', 'decision'].includes(chapter) ? '/suppliers' : ''}` : '/');
  };

  const busy = jumping || Boolean(step);
  return (
    <aside className={`dock${step ? ' running' : ''}`} aria-label="Demo clock">
      <p>
        <b>{clock(state.now)}</b>
        <span aria-live="polite"><strong>{step?.title ?? 'Demo clock'}</strong><small>{step?.detail ?? <>{longDate(state.now)}<span className="wide-only">, US Central</span></>}</small></span>
      </p>
      <div>
        {step
          ? <button type="button" className="go" onClick={stop}>Stop demo</button>
          : <button type="button" className="go" id="next-step" disabled={playing || jumping} onClick={next} title="Carry out the steps on screen, one after another, until you stop">Start demo</button>}
        <button type="button" className="more-toggle phone" aria-label="More demo controls" aria-expanded={more || playing} onClick={() => setMore(!more)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1.8" /><circle cx="10" cy="10" r="1.8" /><circle cx="16" cy="10" r="1.8" /></svg>
        </button>
        <div className={`dock-more${(more || playing) && !step ? ' open' : ''}`}>
        <button type="button" disabled={busy} id="run-clock" aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Let time run'}</button>
        <select aria-label="Jump to a point in the Dallas story" value="" disabled={busy} onChange={(e) => { setMore(false); jump(e.target.value); }}>
          <option value="" disabled>{jumping ? 'Loading' : 'Jump to a stage'}</option>
          {CHAPTERS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" disabled={busy} onClick={() => { setPlaying(false); setMore(false); story(); }}>Start over</button>
        </div>
      </div>
    </aside>
  );
}
