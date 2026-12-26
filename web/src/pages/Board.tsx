import { Link } from 'react-router';
import { useState } from 'react';
import { api, useData, useHub } from '../api';
import { useNow } from '../File';
import { FLOW } from '../../../shared/flow.js';
import { can, rolesOf } from '../../../shared/permissions.js';
import { clock, ms, span, when } from '../format';
import { Confirm, FormDialog } from '../FormDialog';
import { Title } from '../InfoMark';
import { GroundLine } from '../GroundLine';
import { Band, Do, Guard, Loading, RoleBadge, Urgency } from '../ui';

const HOUR = 3_600_000;
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

const stepOf = (i: any) => { const n = FLOW.findIndex((s) => s.key === i.next.step); return `Step ${n + 1}, ${FLOW[n].title}`; };

export function Board() {
  const { state } = useHub();
  const { data, error } = useData<any[]>('/incidents');
  const { data: reports } = useData<any[]>('/reports');
  const [only, setOnly] = useState(false);
  const clockNow = useNow();
  if (!data) return <Loading error={error} />;
  const now = clockNow;
  // One time axis for every aircraft, so the lines can be compared.
  const from = Math.min(ms(now) - 6 * HOUR, ...data.map((i) => ms(i.grounded_at))) - HOUR;
  const to = Math.max(ms(now) + 8 * HOUR, ...data.map((i) => (i.rts_eta ? ms(i.rts_eta) : 0))) + 1.5 * HOUR;
  const step = [2, 3, 4, 6, 12, 24, 48].find((h) => (to - from) / HOUR / h <= 9) ?? 96;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / (step * HOUR)) * step * HOUR; t < to; t += step * HOUR) ticks.push(t);
  const x = (t: number) => ((t - from) / (to - from)) * 100;
  const n = data.length;

  const me = state.user.role;
  const mine = (i: any) => rolesOf(me).includes(i.next.role);
  const groups: [string, any[]][] = me === 'viewer' ? [['', data]] : [
    ['Your turn', data.filter(mine)],
    ...(only ? [] : [['Waiting for others', data.filter((i) => !mine(i))] as [string, any[]]]),
  ];
  const row = (i: any) => (
    <li key={i.id}>
      <Link to={`/incidents/${i.id}/${i.next.step}`}>
        <div className="craft-id">
          <strong className="reg">{i.registration}</strong>
          <span>{i.station}</span>
          <Urgency level={i.urgency} />
        </div>
        <div className="todo">
          <p><b>{i.next.text}</b></p>
          <p>{i.fault}{i.overdue ? <em>, {i.overdue} overdue</em> : ''}</p>
          <RoleBadge role={i.next.role} />
        </div>
        <GroundLine from={from} to={to} start={i.grounded_at} now={now} end={i.rts_eta}
          label={`On the ground for ${span(i.grounded_at, now)}${i.rts_eta ? `, expected back in service at ${when(i.rts_eta, now)}` : ''}`} />
        <div className="craft-state">
          <b>{span(i.grounded_at, now)}</b>
          <span>{stepOf(i)}</span>
          <span>{i.part_eta ? `Part ${when(i.part_eta, now)}` : 'No ETA yet'}</span>
        </div>
      </Link>
    </li>
  );

  return (
    <>
      <Band className={n ? 'deep' : ''}>
      <div className="head">
        <Title about="aircraft">{COUNT[n] ?? n} aircraft on the ground</Title>
        <Guard perm="createIncident"><Link className="button gold" to="/new">Open an incident</Link></Guard>
      </div>
      {n > 0 && <p className="lead">The gold line is time already spent on the ground. Dashes are the time still expected. Select an aircraft to continue with its next step.</p>}
      {!n && <p className="lead">Every aircraft is flying. New incidents will appear here.</p>}
      </Band>
      {n > 0 && me !== 'viewer' && me !== 'lead' && (
        <div className="filter" role="group" aria-label="Show"><button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>All aircraft</button><button type="button" aria-pressed={only} onClick={() => setOnly(true)}>My work</button></div>
      )}
      {n > 0 && (
        <div className="board">
          <div className="axis" aria-hidden="true">
            <span>Aircraft</span><span>Next step</span>
            <div>{ticks.filter((t) => Math.abs(x(t) - x(ms(now))) > 7).map((t) => <span key={t} style={{ left: `${x(t)}%` }}>{clock(new Date(t).toISOString())}</span>)}
              <b style={{ left: `${x(ms(now))}%` }}>Now</b></div><span>On the ground</span>
          </div>
          {only && !groups[0][1].length && <p className="none-mine">Nothing is waiting for you.</p>}
          {groups.map(([title, list]) => list.length > 0 && (
            <section key={title}>
              {title && me !== 'lead' && <h2 className={title === 'Your turn' ? 'turn' : ''}>{title} <span>{list.length}</span></h2>}
              <ul>{list.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
      {reports && <Reports list={reports} now={now} />}
    </>
  );
}

/** Notes from the stations that nobody has opened yet, and the ones that were set aside. */
function Reports({ list, now }: { list: any[]; now: string }) {
  const { state, run } = useHub();
  const { data: aside } = useData<any[]>('/reports?aside=1');
  const [ask, setAsk] = useState<{ kind: 'edit' | 'drop'; row?: any }>();
  const may = can(state.user.role, 'createIncident');
  const row = ask?.row;
  if (!list.length && !aside?.length && !may) return null;
  return (
    <section className="inbox">
      <div className="head"><div><h2>Reports received <span>{list.length}</span></h2>
        <p className="quiet">{list.length ? 'Notes from the stations that are not incidents yet.' : 'No report is waiting.'}</p></div>
        {may && <button type="button" onClick={() => setAsk({ kind: 'edit' })}>Add a report</button>}</div>
      {list.length > 0 && <ul>{list.map((r) => (
        <li key={r.id}>
          <div><b>{r.subject}</b><small>{r.sender}, {when(r.received_at, now)}</small></div>
          <p>{excerpt(r.body)}</p>
          {may && <div className="row"><Link className="button solid" to={`/new?report=${r.id}`}>Open incident</Link>
            <button type="button" className="plain" aria-label={`Edit the report: ${r.subject}`} onClick={() => setAsk({ kind: 'edit', row: r })}>Edit</button>
            <Do kind="plain" work={() => run(() => api('POST', `/reports/${r.id}/dismiss`), 'Report set aside')}>Set aside</Do></div>}
        </li>
      ))}</ul>}
      {aside && aside.length > 0 && (
        <details><summary>{aside.length} set aside</summary>
          <ul className="lines">{aside.map((r) => (
            <li key={r.id}><span><b>{r.subject}</b><br /><small>{r.sender}, {when(r.received_at, now)}. Set aside by {r.dismissed_by}.</small></span>
              {may && <span><Do aria-label={`Put back: ${r.subject}`} work={() => run(() => api('POST', `/reports/${r.id}/restore`), 'Report put back')}>Put back</Do> <button type="button" className="plain" aria-label={`Delete: ${r.subject}`} onClick={() => setAsk({ kind: 'drop', row: r })}>Delete</button></span>}</li>
          ))}</ul></details>
      )}
      {ask?.kind === 'edit' && (
        <FormDialog title={row ? 'Edit the report' : 'Add a report'} text={row ? undefined : 'For a report that came by phone or by message. It waits here until somebody opens it as an incident.'} label={row ? 'Save' : 'Add report'} done={row ? 'Report saved' : 'Report added'} onClose={() => setAsk(undefined)}
          fields={[{ key: 'subject', label: 'Subject', wide: true, max: 160 }, { key: 'sender', label: 'From', max: 120 }, { key: 'station', label: 'Station', max: 80 }, { key: 'body', label: 'What they said', rows: 8 }]}
          start={{ subject: row?.subject ?? '', sender: row?.sender ?? '', station: row?.station ?? '', body: row?.body ?? '' }}
          work={(v) => (row ? api('PATCH', `/reports/${row.id}`, v) : api('POST', '/reports', v))} />
      )}
      {ask?.kind === 'drop' && <Confirm title="Delete this report" text={`"${row.subject}" is deleted for good.`} label="Delete report" done="Report deleted" onClose={() => setAsk(undefined)} work={() => api('DELETE', `/reports/${row.id}`)} />}
    </section>
  );
}

/** The start of a note, without the lines that only repeat who sent it. */
const excerpt = (body: string) => {
  const text = body.split('\n').filter((l) => !/^(from|to|subject|date|sent):/i.test(l.trim())).join(' ').replace(/\s+/g, ' ').trim();
  return text.length > 170 ? `${text.slice(0, 170)}…` : text;
};
