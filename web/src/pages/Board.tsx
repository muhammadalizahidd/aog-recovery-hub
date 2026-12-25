import { Link } from 'react-router';
import { useData, useHub } from '../api';
import { STEPS } from '../../../shared/rules.js';
import { clock, ms, span, when } from '../format';
import { GroundLine } from '../GroundLine';
import { useStory } from '../story';
import { Do, Guard, Loading, RoleBadge, Urgency } from '../ui';

const HOUR = 3_600_000;
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export function Board() {
  const { state } = useHub();
  const { data, error } = useData<any[]>('/incidents');
  const story = useStory();
  if (!data) return <Loading error={error} />;
  const now = state.now;
  // One time axis for every aircraft, so the lines can be compared.
  const from = Math.min(ms(now) - 6 * HOUR, ...data.map((i) => ms(i.grounded_at))) - HOUR;
  const to = Math.max(ms(now) + 8 * HOUR, ...data.map((i) => (i.rts_eta ? ms(i.rts_eta) : 0))) + 1.5 * HOUR;
  const step = [2, 3, 4, 6, 12, 24, 48].find((h) => (to - from) / HOUR / h <= 9) ?? 96;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / (step * HOUR)) * step * HOUR; t < to; t += step * HOUR) ticks.push(t);
  const x = (t: number) => ((t - from) / (to - from)) * 100;
  const n = data.length;

  const me = state.user.role;
  const groups: [string, any[]][] = me === 'viewer' ? [['', data]] : [
    ['Your turn', data.filter((i) => i.next.role === me)],
    ['Waiting for others', data.filter((i) => i.next.role !== me)],
  ];
  const row = (i: any) => (
              <li key={i.id}>
                <Link to={`/incidents/${i.id}`}>
                  <div className="craft-id">
                    <strong className="reg">{i.registration}</strong>
                    <span>{i.station}</span>
                    <Urgency level={i.urgency} />
                  </div>
                  <GroundLine from={from} to={to} start={i.grounded_at} now={now} end={i.rts_eta}
                    label={`On the ground for ${span(i.grounded_at, now)}${i.rts_eta ? `, expected back in service at ${when(i.rts_eta, now)}` : ''}`} />
                  <div className="craft-state">
                    <b>{span(i.grounded_at, now)}</b>
                    <span>{STEPS.find(([k]: string[]) => k === i.status)![1]}</span>
                    <span>{i.part_eta ? `Part ${when(i.part_eta, now)}` : 'No ETA yet'}</span>
                  </div>
                  <div className="todo">
                    <p>{i.fault}{i.overdue ? <em> {i.overdue} overdue</em> : ''}</p>
                    <p><b>Next: {i.next.text}</b> <RoleBadge role={i.next.role} outside={i.part_eta ? 'Courier, simulated' : 'Suppliers, simulated'} /></p>
                  </div>
                </Link>
              </li>
  );

  return (
    <>
      <div className="head">
        <h1>{COUNT[n] ?? n} aircraft on the ground</h1>
        <Guard perm="createIncident"><Link className="button solid" to="/new">Open an incident</Link></Guard>
      </div>
      {n > 0 && <p className="lead">Yellow is time already spent on the ground. Dashes are the time still expected. Select an aircraft to see its steps.</p>}
      {state.demo && !data.some((i) => i.registration === 'N0472R') && (
        <div className="invite"><p><b>New here?</b> Follow one aircraft through every step, from fault to flying.</p><Do kind="solid" work={story}>Start the guided story</Do></div>
      )}
      {!n && <p className="lead">Every aircraft is flying. New incidents will appear here.</p>}
      {n > 0 && (
        <div className="board">
          <div className="axis" aria-hidden="true">
            <div>{ticks.filter((t) => Math.abs(x(t) - x(ms(now))) > 7).map((t) => <span key={t} style={{ left: `${x(t)}%` }}>{clock(new Date(t).toISOString())}</span>)}
              <b style={{ left: `${x(ms(now))}%` }}>Now</b></div>
          </div>
          {groups.map(([title, list]) => list.length > 0 && (
            <section key={title}>
              {title && <h2 className={title === 'Your turn' ? 'turn' : ''}>{title} <span>{list.length}</span></h2>}
              <ul>{list.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
