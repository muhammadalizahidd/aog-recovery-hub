import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useData } from '../api';
import { date, hours, ms, when } from '../format';
import { Band, Loading, RoleBadge } from '../ui';

export function Summary() {
  const { data: s, error } = useData('/summary');
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  if (!s) return <Loading error={error} />;
  const total = s.stages.reduce((a: number, x: any) => a + x.minutes, 0) || 1;
  const slowest = [...s.stages].sort((a: any, b: any) => b.minutes - a.minutes)[0];
  const length = (h: any) => (ms(h.released_at ?? h.closed_at) - ms(h.grounded_at)) / 60000;
  const longest = Math.max(...s.history.map(length), 1);
  const rows = s.history.filter((h: any) => `${h.registration} ${h.station} ${h.fault} ${h.ref} ${h.status}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <Band><h1>{slowest.label} takes {Math.round((slowest.minutes / total) * 100)}% of the time on the ground</h1>
      <p className="lead">Closed incidents averaged {hours(s.average_minutes)} from grounding to release.</p>
      <div className="stages" role="img" aria-label={s.stages.map((x: any) => `${x.label} ${hours(x.minutes)}`).join(', ')}>
        {s.stages.map((x: any) => (
          <div key={x.label} className={`${x.minutes / total < 0.08 ? 'thin' : ''}${x === slowest ? ' top-stage' : ''}`} style={{ flexGrow: x.minutes }}><i /><b>{hours(x.minutes)}</b><span>{x.label}</span></div>
        ))}
      </div></Band>
      <div className="trio">
        <section>
          <h2>Open incidents <span>{s.open.length}</span></h2>
          <ul className="lines">{s.steps.map((x: any) => <li key={x.key} className={x.count ? '' : 'none'}><span>{x.label}</span><b>{x.count}</b></li>)}</ul>
        </section>
        <section>
          <h2>Overdue tasks <span className={s.overdue.length ? 'late' : ''}>{s.overdue.length}</span></h2>
          {!s.overdue.length && <p className="quiet">Nothing is overdue.</p>}
          <ul className="lines">{s.overdue.map((a: any) => <li key={a.id}><span><Link to={`/incidents/${a.incident_id}`}>{a.registration}</Link> {a.title}<br /><RoleBadge role={a.owner_role} /></span><span className="quiet">due {when(a.due_at, s.now)}</span></li>)}</ul>
        </section>
      </div>
      <section className="sheet"><div className="head"><h2>History</h2>
        <input type="search" aria-label="Search the history" placeholder="Aircraft, station or fault" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <div className="scroll">
        <table>
          <thead><tr><th>Aircraft</th><th>Fault</th><th>Grounded</th><th>Time on ground</th></tr></thead>
          <tbody>{rows.map((h: any) => (
            <tr key={h.id} onClick={() => navigate(`/incidents/${h.id}`)}>
              <td><Link className="mono" to={`/incidents/${h.id}`} onClick={(e) => e.stopPropagation()}>{h.registration}</Link><br />{h.station}</td>
              <td>{h.fault}{h.status === 'cancelled' && <em className="late"> Cancelled</em>}</td>
              <td>{date(h.grounded_at)}</td>
              <td><div className="bar"><i><b style={{ width: `${(length(h) / longest) * 100}%` }} /></i><span>{hours(length(h))}</span></div></td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length && <p className="quiet">Nothing matches that search.</p>}
      </div>
      </section>
      <p className="fine">All figures are calculated from synthetic data.</p>
    </>
  );
}
