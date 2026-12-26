import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { ABOUT, type About } from '../about';
import { ROLES } from '../../../shared/rules.js';
import { PERMISSIONS, ROLE_INFO, can } from '../../../shared/permissions.js';
import { useHub, type Role } from '../api';
import { roleTitle } from '../format';
import { Title } from '../InfoMark';
import { FLOW } from '../../../shared/flow.js';
import { Band, RoleBadge, Tick } from '../ui';

const ROLE_KEYS = Object.keys(ROLES) as Role[];
const GROUPS = [...new Set(Object.values(PERMISSIONS).map((p) => p.group))];

const WHERE = {
  file: 'Everything is saved on the computer that runs the app, and is still there after a restart.', server: 'Everything is saved in the company database and shared by all users.',
  browser: 'Everything is saved in this browser. Another browser or computer has its own copy.', memory: 'Changes last until the app is stopped.',
};

const PAGES: [string, string, About][] = [['/dashboard', 'Dashboard', 'dashboard'], ['/', 'Aircraft', 'aircraft'], ['/parts', 'Parts', 'parts'], ['/setup', 'Setup', 'setup']];

export function Guide() {
  const { state } = useHub();
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 60);
    return () => clearTimeout(t);
  }, [hash]);
  return (
    <div className="guide">
      <Band><Title about="help">Help</Title>
      <p className="lead">AOG means "aircraft on ground": it has a fault and cannot fly until it is fixed. This app takes one aircraft from the first report to flying again. Work through the nine steps with the button at the bottom right. Each step belongs to one role, and the app always names the person whose turn it is.</p></Band>

      <section>
        <h2>The pages</h2>
        <ul className="answers">
          {PAGES.map(([to, name, about]) => <li key={to}><Link to={to}><b>{name}</b></Link><br />{ABOUT[about].join(' ')}</li>)}
        </ul>
        <p className="quiet">The small “i” beside each title gives the same explanation on the page itself.</p>
      </section>

      <section>
        <h2>The people</h2>
        <ul className="people">
          {ROLE_KEYS.map((r) => (
            <li key={r}>
              <div><h3>{roleTitle(r)}</h3><p className="quiet">{state.team[r]}</p></div>
              <p><b>{ROLE_INFO[r].job}</b></p>
              <ul>{ROLE_INFO[r].does.map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="quiet">{ROLE_INFO[r].not}.</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>The steps</h2>
        <ol className="steps plain-steps">{FLOW.map((s, n) => <li key={s.key}><span className="dot">{n + 1}</span><div><b>{s.title}</b><p>{s.why}</p></div><RoleBadge role={s.role as Role} /></li>)}</ol>
      </section>

      <section id="roles">
        <h2>Who can do what</h2>
        <p className="quiet">The server enforces this table. A padlock in the app marks anything your role cannot do.</p>
        <div className="scroll">
          <table className="matrix">
            <thead><tr><th scope="col">Operation</th>{ROLE_KEYS.map((r) => <th scope="col" key={r} className={r === state.user.role ? 'me' : ''}><span>{roleTitle(r)}{r === state.user.role && <small>You</small>}</span></th>)}</tr></thead>
            {GROUPS.map((g) => (
              <tbody key={g}>
                <tr><th scope="rowgroup" colSpan={ROLE_KEYS.length + 1}>{g}</th></tr>
                {Object.entries(PERMISSIONS).filter(([, p]) => p.group === g).map(([key, p]) => (
                  <tr key={key}><th scope="row">{p.label}</th>
                    {ROLE_KEYS.map((r) => <td key={r} className={r === state.user.role ? 'me' : ''}>{can(r, key as keyof typeof PERMISSIONS) ? <span className="yes"><Tick /><span className="sr">Yes</span></span> : <span className="no"><span aria-hidden="true">–</span><span className="sr">No</span></span>}</td>)}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      <section>
        <h2>What the markings mean</h2>
        <ul className="legend">
          <li><div className="ground" aria-hidden="true"><i className="taxi" style={{ left: 0, width: '55%' }} /><i className="taxi ahead" style={{ left: '55%', width: '45%' }} /></div><p><b>Gold line.</b> Time on the ground. Dashes are time still expected.</p></li>
          <li><div className="again" aria-hidden="true">Needs attention</div><p><b>Check again.</b> A correction or a problem reached this step. The reason is written in it.</p></li>
          <li><div className="swatch" aria-hidden="true">Now</div><p><b>Gold step.</b> The step where the recovery stands now. Green steps are done.</p></li>
        </ul>
      </section>

      <section>
        <h2>Correcting a mistake</h2>
        <ul className="answers">
          <li><b>Open the step and change the value.</b> Every finished step can be opened from the bar at the top. If the change affects other steps, the app says what will follow before it saves.</li>
          <li><b>Steps marked “Check again” need another look.</b> They rested on the old value. The reason is written in the step, and the main button leads you through only those steps.</li>
          <li><b>An order is never cancelled by accident.</b> The duty manager has to confirm it.</li>
          <li><b>What you added can be removed.</b> Parts, tasks, uploads, drafts, reports and suppliers each have their own button. A rejection can be taken back.</li>
          <li><b>An incident opened by mistake</b> is cancelled first. The duty manager can then delete it for good.</li>
          <li><b>A closed incident is read-only.</b> The duty manager can reopen it with a reason. The history keeps old and new values, who changed them and when.</li>
        </ul>
      </section>
      <section>
        <h2>Where the data is kept</h2>
        <p>{WHERE[state.storage]} Supplier replies come from sample companies and arrive at once. No email leaves this app.</p>
      </section>
    </div>
  );
}
