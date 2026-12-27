import { startTransition, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Check, FileWarning, Smartphone } from 'lucide-react';
import { Link } from 'react-router';
import { DEFAULT_WEIGHTS, DOCS, FACTORS, ROLES, rankQuotes } from '../../../shared/rules.js';
import { FLOW } from '../../../shared/flow.js';
import { DALLAS_NOTE, SUPPLIERS } from '../../../server/src/samples.js';
import { hours, money } from '../format';
import { useSlide } from '../slide';
import { picture, useTheme } from '../theme';
import { ThemeMenu } from '../ThemeMenu';
import { InfoMark } from '../InfoMark';
import { Brand } from '../ui';
import { useProgress } from './useProgress';
import './landing.css';

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const on = () => setPast(scrollY > innerHeight * 0.5);
    on();
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  // The first screen appears before the rest of the page is built.
  const [rest, setRest] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => startTransition(() => setRest(true)), 60);
    return () => clearTimeout(t);
  }, []);
  const soon = { onPointerEnter: onSignIn, onFocus: onSignIn };
  const go = <Link className="button gold" to="/login" {...soon}>Sign in<ArrowRight aria-hidden="true" /></Link>;
  return (
    <div className="landing">
      <a className="skip" href="#recovery">Skip to content</a>
      <header className={`site${past ? ' solid-bar' : ''}`}>
        <a href="#top" className="brand"><Brand /></a>
        <nav aria-label="On this page"><a href="#recovery">The first report</a><a href="#compare">Suppliers</a><a href="#team">The team</a><a href="#limits">Who decides</a></nav>
        <div><ThemeMenu /><Link className="button to-mobile" to="/mobile"><Smartphone aria-hidden="true" />Mobile view</Link><Link className={`button ${past ? 'gold' : 'ghost'}`} to="/login" {...soon}>Sign in</Link></div>
      </header>
      <main>
        <Stand go={go} />
        {rest && <><Report /><Compare /><Team /><Limits /><Away go={go} /></>}
      </main>
      <footer className="site-foot">
        <span className="brand"><Brand /></span>
        <p>Synthetic data, illustrative scenario. Every aircraft, part, company and message is fictional. Nothing here establishes parts eligibility, conformity or airworthiness.</p>
      </footer>
    </div>
  );
}

const Picture = ({ name, alt, ...rest }: { name: string; alt: string; fetchPriority?: 'high' | 'low' }) => {
  const theme = useTheme();
  return <picture><source media="(max-aspect-ratio: 4/5)" srcSet={picture(name.replace('stand', 'stand-phone'), theme)} /><img src={picture(name, theme)} alt={alt} {...rest} /></picture>;
};

/** The aircraft that cannot leave. Scrolling peels its skin back from the nose to show why. */
function Stand({ go }: { go: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useProgress(ref, 'pinned');
  return (
    <section className="stand" id="top" ref={ref}>
      <div className="stand-view">
        <div className="plate">
          <Picture name="stand" alt="An airliner parked on a wet stand at night" fetchPriority="high" />
          <div className="skin"><Picture name="stand-skin" alt="" fetchPriority="low" /></div>
          <i className="scan" aria-hidden="true" />
          <p className="valve"><b>Bleed air valve</b><span>SYN-4471-02</span></p>
        </div>
        <div className="stand-copy">
          <h1><span>One grounded aircraft. </span><span>One clear next step.</span></h1>
          <p>AOG Recovery follows an aircraft that cannot fly from the first report to its release, and always shows who acts next.</p>
          <div className="actions">{go}<a className="button ghost" href="#recovery">See the recovery<ArrowDown aria-hidden="true" /></a></div>
        </div>
        <div className="stand-cause">
          <h2>One valve will not close.</h2>
          <p>N0472R is stuck in Dallas. Flight RB 218 leaves at 09:40 with 132 people booked, and there is no spare at the station.</p>
        </div>
        <div className="stand-note">Fictional aircraft and data<InfoMark of="front" /></div>
      </div>
    </section>
  );
}

const FOUND: [string, string, string][] = [
  ['Aircraft', 'N0472R, SJ-200', 'N0472R (SJ-200)'],
  ['Station', 'Dallas', 'AOG at Dallas'],
  ['Grounded at', '06:10 Central', 'as of 06:10 CT'],
  ['Fault', 'Left bleed air valve will not close', 'the left bleed air valve, it will not close on command'],
  ['Part to confirm', 'SYN-4471-02', 'SYN-4471-02'],
  ['Next flight', 'RB 218 at 09:40', 'RB 218 at 09:40'],
  ['Passengers', '132', '132 booked'],
];

/** The technician's note beside the facts taken from it. Choosing a fact marks its words in the note. */
function Report() {
  const [at, setAt] = useState(3);
  const [before, after] = DALLAS_NOTE.split(FOUND[at][2]);
  return (
    <section className="report" id="recovery">
      <div className="say">
        <h2>It starts with a note from the ramp</h2>
        <p>Paste what the technician wrote. The app fills in the report and shows the words behind every detail. What the note leaves out is marked, so somebody asks.</p>
      </div>
      <div className="note-pair">
        <pre className="note">{before}<mark key={at}>{FOUND[at][2]}</mark>{after}</pre>
        <ul className="found">
          {FOUND.map(([label, value], n) => (
            <li key={label}><button type="button" aria-pressed={n === at} onClick={() => setAt(n)} onPointerEnter={(e) => e.pointerType === 'mouse' && setAt(n)}><span>{label}</span><b>{value}</b></button></li>
          ))}
          <li className="absent"><span>Station contact</span><b>Not in the note. Ask for a name and number.</b></li>
        </ul>
      </div>
    </section>
  );
}

type Factor = keyof typeof FACTORS;
type Weights = Record<Factor, number>;
const KEYS = Object.keys(FACTORS) as Factor[];
const REQUIRED = Object.keys(DOCS) as (keyof typeof DOCS)[];
const QUOTES = SUPPLIERS.slice(0, 3).map((s: any) => ({ id: s.id, name: s.name, city: s.city, lead_minutes: s.profile.lead, price_cents: s.profile.price * 100, shipping_risk: s.profile.risk, docs: s.profile.docs }));
const PRESETS: [string, Weights][] = [
  ['Balanced', DEFAULT_WEIGHTS],
  ['Fastest first', { time: 70, documents: 20, shipping: 5, price: 5 }],
  ['Safest delivery', { time: 15, documents: 35, shipping: 45, price: 5 }],
  ['Lowest price', { time: 15, documents: 15, shipping: 5, price: 65 }],
];

/** The scoring rules of the app, running on the three quotes of the Dallas case. */
function Compare() {
  const [pick, setPick] = useState(0);
  const weights = PRESETS[pick][1];
  const ranked = rankQuotes(QUOTES, REQUIRED, weights) as any[];
  const list = useSlide<HTMLOListElement>(ranked.map((q) => q.id).join());
  return (
    <section className="compare-site" id="compare">
      <div className="say">
        <h2>Decide what matters. See who comes first.</h2>
        <p>Here are three suppliers that have the valve. The app scores each one by fixed rules that anyone can read. Change the priority and the order changes with it.</p>
        <div className="presets" role="group" aria-label="What matters most">
          {PRESETS.map(([label], n) => <button type="button" key={label} aria-pressed={n === pick} onClick={() => setPick(n)}>{label}</button>)}
        </div>
      </div>
      <ol className="race" ref={list} aria-live="polite">
        {ranked.map((q, n) => {
          const missing = REQUIRED.filter((d) => !q.docs.includes(d));
          return (
            <li key={q.id} data-id={q.id} className={n ? '' : 'first'}>
              <strong>{q.total.toFixed(1)}</strong>
              <div>
                <h3>{q.name}</h3>
                <p>{hours(q.lead_minutes)} to the aircraft, {money(q.price_cents)}, {q.shipping_risk} shipping risk</p>
                <p className={missing.length ? 'lacks' : 'has'}>{missing.length ? <><FileWarning aria-hidden="true" />{missing.map((d) => DOCS[d]).join(', ')} missing. It cannot be approved yet.</> : <><Check aria-hidden="true" />All three documents are here</>}</p>
              </div>
              <div className="parts-of" aria-hidden="true">{KEYS.map((k) => <i key={k} className={k} style={{ width: `${q.points[k]}%` }} />)}</div>
            </li>
          );
        })}
      </ol>
      <ul className="race-key">{KEYS.map((k) => <li key={k}><i className={k} />{FACTORS[k]} <b>{weights[k]}%</b></li>)}</ul>
    </section>
  );
}

const LANES: [string, string, string][] = [
  ['coordinator', ROLES.coordinator, 'Jordan Vale'], ['reviewer', ROLES.reviewer, 'Sam Okonkwo'], ['manager', ROLES.manager, 'Robin Lindqvist'],
];

function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const change = () => setOn(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return on;
}

/** Nine steps on three lanes. One line runs through them, because one person always holds the next step. */
function Team() {
  const [at, setAt] = useState(0);
  const step = FLOW[at];
  const lane = (role: string) => LANES.findIndex(([r]) => r === role);
  // On phones the lanes stand upright and the steps go down.
  const tall = useMedia('(max-width: 700px)');
  const along = (n: number) => n * 100 + 50;
  const across = (n: number) => lane(FLOW[n].role) * 100 + 50;
  const point = (a: number, b: number) => (tall ? `${b} ${a}` : `${a} ${b}`);
  const path = FLOW.map((_, n) => (n ? `C${point(along(n) - 50, across(n - 1))} ${point(along(n) - 50, across(n))} ${point(along(n), across(n))}` : `M${point(along(0), across(0))}`)).join('');
  const place = (n: number) => { const [a, b] = [`${along(n) / 9}%`, `${across(n) / 3}%`]; return tall ? { left: b, top: a } : { left: a, top: b }; };
  const owner = LANES[lane(step.role)];
  return (
    <section className="team" id="team">
      <div className="say">
        <h2>Nine steps. No guessing whose turn it is.</h2>
      </div>
      <div className="lanes-site">
        <ul aria-hidden="true">{LANES.map(([r, title, name]) => <li key={title} className={r === step.role ? 'on' : ''}><b>{title}</b><span>{name}</span></li>)}</ul>
        <div>
          <svg viewBox={tall ? '0 0 300 900' : '0 0 900 300'} preserveAspectRatio="none" aria-hidden="true">
            <path d={tall ? 'M100 0V900M200 0V900' : 'M0 100H900M0 200H900'} className="rule" />
            <path d={path} className="route" />
            <path d={path} className="route done" pathLength={FLOW.length - 1} style={{ strokeDasharray: `${at} 99` }} />
          </svg>
          {FLOW.map((s, n) => (
            <button type="button" key={s.key} className={n === at ? 'now' : n < at ? 'done' : ''} aria-pressed={n === at} aria-label={`Step ${n + 1}: ${s.title}`} style={place(n)} onClick={() => setAt(n)}>{n + 1}</button>
          ))}
        </div>
      </div>
      <div className="step-card" aria-live="polite">
        <div key={at}><h3>{step.title}</h3><p>{step.why}</p></div>
        <p className="by"><b>{owner[1]}</b><span>{owner[2]}</span></p>
        <button type="button" className="gold" onClick={() => setAt((at + 1) % FLOW.length)}>{at === FLOW.length - 1 ? 'Back to the start' : 'Next step'}<ArrowRight aria-hidden="true" /></button>
      </div>
    </section>
  );
}

function Limits() {
  return (
    <section className="limits" id="limits">
      <h2>The app does the reading. People make the decisions.</h2>
      <div>
        <div><h3>What AI may do</h3>
          <ul><li>Read a note or a supplier email, and show where each value came from</li><li>Draft the message to the customer</li><li>Explain a score that fixed rules have calculated</li></ul></div>
        <div><h3>What only a person may do</h3>
          <ul><li>Confirm the part number and review its documents</li><li>Approve a supplier, with a reason that stays in the record</li><li>Send a message to the customer</li><li>Release the aircraft, outside this app, as qualified staff</li></ul></div>
      </div>
    </section>
  );
}

/** The same aircraft, leaving. */
function Away({ go }: { go: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const theme = useTheme();
  useProgress(ref, 'entering');
  return (
    <section className="away" ref={ref}>
      <img className="sky" src={picture('dawn', theme)} alt="" loading="lazy" />
      <img className="jet" src={picture('dawn-jet', theme)} alt="The same airliner climbing away at dawn" loading="lazy" />
      <div>
        <h2>Then it flies.</h2>
        <p>Open the report from Dallas and take N0472R through all nine steps yourself. If something was wrong, go back and correct it. The other steps follow.</p>
        {go}
      </div>
    </section>
  );
}
