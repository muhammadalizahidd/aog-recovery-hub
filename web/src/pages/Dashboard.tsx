import { ArrowRight } from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { rolesOf } from '../../../shared/permissions.js';
import { useData, type Role } from '../api';
import { useNow } from '../File';
import { date, hours, money, ms, span, when } from '../format';
import { Title } from '../InfoMark';
import { Band, Loading, RoleBadge, Urgency } from '../ui';

const RANK: Record<string, number> = { critical: 0, high: 1, standard: 2 };
const DESK: Role[] = ['coordinator', 'reviewer', 'manager'];
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const whole = (minutes: number) => (minutes >= 600 ? `${Math.round(minutes / 60)} h` : hours(minutes));

/** The state of the desk: key figures, the way to the aircraft, then everything else. */
export function Dashboard() {
  const { data: s, error } = useData('/summary');
  const { data: open } = useData<any[]>('/incidents');
  const now = useNow();
  if (!s || !open) return <Loading error={error} />;
  const critical = open.filter((i) => i.urgency === 'critical').length;
  const booked = open.reduce((a, i) => a + (i.passengers ?? 0), 0);
  const flights = open.filter((i) => i.passengers).length;
  const next = s.arrivals.find((a: any) => a.eta);
  const urgent = [...open].sort((a, b) => (RANK[a.urgency] ?? 3) - (RANK[b.urgency] ?? 3) || ms(a.grounded_at) - ms(b.grounded_at));
  const recoveries = s.history.filter((h: any) => h.released_at);
  return (
    <div className="dash">
      <Band className="deep"><Title about="dashboard">Dashboard</Title>
        <p className="lead">{open.length ? `${some(open.length, 'aircraft', 'aircraft')} on the ground${critical ? `, ${critical} critical` : ''}. ${s.overdue.length ? `${some(s.overdue.length, 'task')} overdue.` : 'Nothing is overdue.'}` : 'Every aircraft is flying.'}</p></Band>
      <ul className="kpis" aria-label="Key figures">
        <Kpi label="Aircraft on the ground" value={open.length} note={critical ? `${critical} critical` : 'None critical'} loud={critical > 0} />
        <Kpi label="Passengers affected" value={booked} note={flights ? `Booked on ${some(flights, 'next flight')}` : 'No flight recorded'} />
        <Kpi label="Average time on ground" value={recoveries.length ? whole(s.average_minutes) : 'None yet'} note={`${some(recoveries.length, 'recovery', 'recoveries')} so far`} />
        <Kpi label="Overdue tasks" value={s.overdue.length} note={s.overdue.length ? `Oldest was due ${when(s.overdue[0].due_at, now)}` : 'Nothing is late'} loud={s.overdue.length > 0} />
        <Kpi label="Parts on order" value={s.arrivals.length} note={next ? `Next one due ${when(next.eta, now)}` : 'None expected'} />
        <Kpi label="Ordered in 30 days" value={money(Math.round(s.month.spent_cents / 100) * 100)} note={`${some(s.month.orders, 'order')}, ${s.month.closed} closed`} />
      </ul>

      <section className="to-aircraft" aria-labelledby="to-aircraft">
        <div>
          <h2 id="to-aircraft">{open.length ? 'Aircraft on the ground' : 'No aircraft on the ground'}</h2>
          <p>{open.length ? 'See every aircraft with its next step, and continue the work.' : 'Open an incident, or read the reports from the stations.'}</p>
          <Link className="button gold" to="/">Open the Aircraft page<ArrowRight aria-hidden="true" /></Link>
        </div>
        {open.length > 0 && <ul>{urgent.slice(0, 4).map((i) => (
          <li key={i.id}><Link to={`/incidents/${i.id}/${i.next.step}`}>
            <span><b className="reg">{i.registration}</b><small>{i.station}</small></span><Urgency level={i.urgency} />
            <span className="next-text">{i.next.text}</span><b className="so-long">{span(i.grounded_at, now)}</b><ArrowRight aria-hidden="true" />
          </Link></li>
        ))}{open.length > 4 && <li className="rest"><Link to="/">And {open.length - 4} more</Link></li>}</ul>}
      </section>

      <Stages s={s} any={recoveries.length > 0} />
      <div className="duo">
        <Panel title="Time on the ground, by recovery" note="The latest recoveries, oldest first."><Columns list={recoveries.slice(0, 12).reverse()} average={s.average_minutes} /></Panel>
        <Panel title="Open incidents by step" count={open.length}>
          <Bars rows={s.steps.map((x: any) => ({ key: x.key, label: x.label, value: x.count }))} />
        </Panel>
        <Panel title="Whose turn it is" note="Aircraft waiting for each role.">
          <Bars rows={DESK.map((r) => ({ key: r, label: <RoleBadge role={r} />, value: open.filter((i) => rolesOf(r).includes(i.next.role)).length }))} />
        </Panel>
        <Panel title="Overdue tasks" count={s.overdue.length} loud={s.overdue.length > 0}>
          {!s.overdue.length && <p className="quiet">Nothing is overdue.</p>}
          <ul className="lines">{s.overdue.map((a: any) => <li key={a.id}><span><Link to={`/incidents/${a.incident_id}`}>{a.registration}</Link> {a.title}<br /><RoleBadge role={a.owner_role} /></span><span className="quiet">due {when(a.due_at, now)}</span></li>)}</ul>
        </Panel>
        <Panel title="Parts on order" count={s.arrivals.length}>
          {!s.arrivals.length && <p className="quiet">No part is on order.</p>}
          <ul className="lines">{s.arrivals.map((a: any) => <li key={a.id}><span><Link to={`/incidents/${a.incident_id}/delivery`}>{a.registration}</Link> in {a.station}<br /><small>{a.description}, {a.status === 'ordered' ? 'not sent yet' : 'on its way'}</small></span><span className="quiet">{a.eta ? `due ${when(a.eta, now)}` : 'No time yet'}</span></li>)}</ul>
        </Panel>
        <Again list={[...s.history.filter((h: any) => h.status !== 'cancelled'), ...s.open]} now={now} />
      </div>
      <Suppliers list={s.suppliers} />
      <History list={s.history} />
      <p className="fine">All figures are calculated from synthetic data.</p>
    </div>
  );
}

const Kpi = ({ label, value, note, loud }: { label: string; value: ReactNode; note: string; loud?: boolean }) => (
  <li><span>{label}</span><b>{value}</b><small className={loud ? 'late' : ''}>{note}</small></li>
);

const Panel = ({ title, count, note, loud, children }: { title: string; count?: number; note?: string; loud?: boolean; children: ReactNode }) => (
  <section className="sheet panel"><h2>{title}{count != null && <span className={loud ? 'late' : ''}>{count}</span>}</h2>{note && <p className="quiet">{note}</p>}{children}</section>
);

/** Counts on one scale, with the number beside each bar. */
function Bars({ rows }: { rows: { key: string; label: ReactNode; value: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return <ul className="bars">{rows.map((r) => <li key={r.key} className={r.value ? '' : 'none'}><span>{r.label}</span><i><b style={{ width: `${(r.value / top) * 100}%` }} /></i><strong>{r.value}</strong></li>)}</ul>;
}

/** Where the time goes between grounding and release. */
function Stages({ s, any }: { s: any; any: boolean }) {
  if (!any) return null;
  const total = s.stages.reduce((a: number, x: any) => a + x.minutes, 0) || 1;
  const slowest = [...s.stages].sort((a: any, b: any) => b.minutes - a.minutes)[0];
  return (
    <section className="sheet panel">
      <h2>{slowest.label} takes {Math.round((slowest.minutes / total) * 100)}% of the time on the ground</h2>
      <p className="quiet">Finished recoveries averaged {hours(s.average_minutes)} from grounding to release.</p>
      <div className="stages" role="img" aria-label={s.stages.map((x: any) => `${x.label} ${hours(x.minutes)}`).join(', ')}>
        {s.stages.map((x: any) => (
          <div key={x.label} title={`${x.label}: ${hours(x.minutes)}, ${Math.round((x.minutes / total) * 100)}%`} className={`${x.minutes / total < 0.08 ? 'thin' : ''}${x === slowest ? ' top-stage' : ''}`} style={{ flexGrow: x.minutes }}><i /><b>{hours(x.minutes)}</b><span>{x.label}</span></div>
        ))}
      </div>
    </section>
  );
}

const length = (h: any) => (ms(h.released_at ?? h.closed_at) - ms(h.grounded_at)) / 60000;

/** One column for each recovery. The same values are in the history table below. */
function Columns({ list, average }: { list: any[]; average: number }) {
  if (!list.length) return <p className="quiet">No aircraft has been released yet.</p>;
  const top = Math.max(...list.map(length));
  const longest = list.find((h) => length(h) === top);
  return (
    <div className="columns">
      <div>
        {list.map((h) => (
          <Link key={h.id} to={`/incidents/${h.id}`} style={{ '--h': `${(length(h) / top) * 100}%` } as CSSProperties} aria-label={`${h.registration} in ${h.station}, ${date(h.grounded_at)}: ${hours(length(h))}`}>
            {(h === longest || h === list.at(-1)) && <b>{Math.round(length(h) / 60)} h</b>}
            <i />
            <span className="tip"><strong>{hours(length(h))}</strong>{h.registration}, {h.station}<br />{h.fault}</span>
          </Link>
        ))}
        <hr style={{ bottom: `${Math.min(1, average / top) * 100}%` }} />
      </div>
      <p><span>{date(list[0].grounded_at)}</span><span className="average">Average {hours(average)}</span><span>{list.length > 1 && date(list.at(-1).grounded_at)}</span></p>
    </div>
  );
}

/** Aircraft that were grounded more than once, which may point to a fault that keeps coming back. */
function Again({ list, now }: { list: any[]; now: string }) {
  const by = new Map<string, { n: number; minutes: number }>();
  for (const h of list) {
    const x = by.get(h.registration) ?? { n: 0, minutes: 0 };
    by.set(h.registration, { n: x.n + 1, minutes: x.minutes + (ms(h.released_at ?? h.closed_at ?? now) - ms(h.grounded_at)) / 60000 });
  }
  const rows = [...by].filter(([, x]) => x.n > 1).sort((a, b) => b[1].n - a[1].n || b[1].minutes - a[1].minutes).slice(0, 3);
  return (
    <Panel title="Grounded more than once" note="Aircraft with several incidents, and their total time on the ground.">
      {!rows.length && <p className="quiet">No aircraft has been grounded twice.</p>}
      <ul className="lines">{rows.map(([reg, x]) => <li key={reg}><span><b>{reg}</b><br /><small>{x.n} incidents</small></span><span className="quiet">{hours(x.minutes)}</span></li>)}</ul>
    </Panel>
  );
}

function Suppliers({ list }: { list: any[] }) {
  if (!list.length) return null;
  return (
    <section className="sheet panel">
      <div className="head"><h2>Supplier record</h2><Link to="/setup">All suppliers</Link></div>
      <p className="quiet">The six suppliers with the most orders. Averages cover every quote they sent.</p>
      <table className="records">
        <thead><tr><th>Supplier</th><th>Asked</th><th>Answered</th><th>Ordered</th><th>Average time to the aircraft</th><th>Average price</th></tr></thead>
        <tbody>{list.slice(0, 6).map((x: any) => (
          <tr key={x.id}><td><b>{x.name}</b><small>{x.city}</small></td><td data-label="Asked">{x.asked}</td><td data-label="Answered">{x.quoted}</td><td data-label="Ordered">{x.ordered}</td>
            <td data-label="Average time">{x.lead_minutes == null ? 'No quote' : hours(x.lead_minutes)}</td><td data-label="Average price">{x.price_cents == null ? 'No quote' : money(Math.round(x.price_cents / 100) * 100)}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function History({ list }: { list: any[] }) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const longest = Math.max(...list.map(length), 1);
  const rows = list.filter((h) => `${h.registration} ${h.station} ${h.fault} ${h.ref} ${h.status}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="sheet panel"><div className="head"><h2>History <span>{list.length}</span></h2>
      <input type="search" aria-label="Search the history" placeholder="Aircraft, station or fault" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
    <div className="scroll">
      <table className="history">
        <thead><tr><th>Aircraft</th><th>Fault</th><th>Grounded</th><th>Time on ground</th></tr></thead>
        <tbody>{rows.map((h) => (
          <tr key={h.id} onClick={() => navigate(`/incidents/${h.id}`)}>
            <td><Link className="mono" to={`/incidents/${h.id}`} onClick={(e) => e.stopPropagation()}>{h.registration}</Link><br />{h.station}</td>
            <td>{h.fault}{h.status === 'cancelled' && <em className="late"> Cancelled</em>}</td>
            <td>{date(h.grounded_at)}</td>
            <td><div className="bar"><i><b style={{ width: `${(length(h) / longest) * 100}%` }} /></i><span>{hours(length(h))}</span></div></td>
          </tr>
        ))}</tbody>
      </table>
      {!rows.length && <p className="quiet">{list.length ? 'Nothing matches that search.' : 'Closed incidents will appear here.'}</p>}
    </div>
    </section>
  );
}
