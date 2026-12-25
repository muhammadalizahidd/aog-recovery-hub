import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { ROLES } from '../../../shared/rules.js';
import { PERMISSIONS, ROLE_INFO, can } from '../../../shared/permissions.js';
import { useHub, type Role } from '../api';
import { roleTitle } from '../format';
import { Steps } from '../Steps';
import { useStory } from '../story';
import { Do } from '../ui';

const ROLE_KEYS = Object.keys(ROLES) as Role[];
const GROUPS = [...new Set(Object.values(PERMISSIONS).map((p) => p.group))];

export function Guide() {
  const { state } = useHub();
  const story = useStory();
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 60);
    return () => clearTimeout(t);
  }, [hash]);
  return (
    <div className="guide">
      <div className="head"><h1>How it works</h1>{state.demo && <Do kind="solid" work={story}>Start the guided story</Do>}</div>
      <p className="lead">AOG means "aircraft on ground": it has a fault and cannot fly until it is fixed. This app takes one aircraft from the first report to flying again. Each step belongs to one role, and the app always names the person whose turn it is.</p>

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
        <Steps />
      </section>

      <section id="roles">
        <h2>Who can do what</h2>
        <p className="quiet">The server enforces this table. A padlock in the app marks anything your role cannot do.</p>
        <div className="scroll">
          <table className="matrix">
            <thead><tr><th scope="col">Operation</th>{ROLE_KEYS.map((r) => <th scope="col" key={r} className={r === state.user.role ? 'me' : ''}><span>{roleTitle(r)}{r === state.user.role && <small>You</small>}</span></th>)}</tr></thead>
            {GROUPS.map((g) => (
              <tbody key={g}>
                <tr><th scope="rowgroup" colSpan={5}>{g}</th></tr>
                {Object.entries(PERMISSIONS).filter(([, p]) => p.group === g).map(([key, p]) => (
                  <tr key={key}><th scope="row">{p.label}</th>
                    {ROLE_KEYS.map((r) => <td key={r} className={r === state.user.role ? 'me' : ''}>{can(r, key as keyof typeof PERMISSIONS) ? <span className="yes"><span aria-hidden="true">✓</span><span className="sr">Yes</span></span> : <span className="no"><span aria-hidden="true">–</span><span className="sr">No</span></span>}</td>)}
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
          <li><div className="ground" aria-hidden="true"><i className="taxi" style={{ left: 0, width: '55%' }} /><i className="taxi ahead" style={{ left: '55%', width: '45%' }} /></div><p><b>Yellow line.</b> Time on the ground. Dashes are time still expected.</p></li>
          <li><div className="hold" aria-hidden="true"><i /></div><p><b>Stop bar.</b> A supplier cannot be approved yet. The reason is written below it.</p></li>
          <li><div className="swatch" aria-hidden="true">Your turn</div><p><b>Yellow panel.</b> The next step is yours. A white panel means it belongs to someone else.</p></li>
        </ul>
      </section>

      {state.demo && (
        <section>
          <h2>Using the demo</h2>
          <p>When a step is finished and the next one is for someone else, the demo changes to that person and tells you. To act as someone else yourself, open the role menu at the top right. It also shows how many aircraft wait for each role.</p>
          <p>The bar at the bottom runs the demo. <b>Start demo</b> carries out the steps on screen, one after another, as the right person. <b>Stop demo</b> stops it at any time, and Start demo carries on from there. A pointer shows each click, and a label says why. When the team is waiting for a supplier or courier, it runs the clock until something happens. <b>Autofill</b>, on forms, fills the empty fields with sample data. <b>Jump to a stage</b> loads a later point in the story. <b>Start over</b> clears your changes.</p>
        </section>
      )}
    </div>
  );
}
