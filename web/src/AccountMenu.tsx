import { Link, useNavigate } from 'react-router';
import { ROLES } from '../../shared/rules.js';
import { useState } from 'react';
import { rolesOf } from '../../shared/permissions.js';
import { api, useBusy, useData, useHub, type Role } from './api';
import { roleTitle } from './format';
import { Menu } from './Menu';
import { Avatar, Dialog, Do } from './ui';

/** Who is signed in. With quick sign-in this is also the place to switch user. */
export function AccountMenu({ signOut }: { signOut: () => void }) {
  const { state, run, switchTo, accountOpen, setAccountOpen } = useHub();
  const navigate = useNavigate();
  const [restore, setRestore] = useState(false);
  const { data } = useData<any[]>('/incidents');
  const [busy, start] = useBusy();
  const { user, team } = state;
  const tasks = (r: Role) => {
    const n = (data ?? []).filter((i) => rolesOf(r).includes(i.next.role)).length;
    return r === 'viewer' ? 'Read only' : n ? `${n} task${n === 1 ? '' : 's'}` : 'No tasks';
  };
  return (
    <>
    <Menu title="Role and account" open={accountOpen} setOpen={setAccountOpen}
      label={<><Avatar name={user.name} /><span className="who"><b>{roleTitle(user.role)}</b><small>{user.name}</small></span></>}>
      {state.quick && (
        <div role="group" aria-label="Switch user">
          <h3>Switch user</h3>
          {(Object.keys(ROLES) as Role[]).map((r) => (
            <button type="button" key={r} className="person" aria-pressed={r === user.role} disabled={busy}
              onClick={() => start(async () => { if (r !== user.role) await switchTo(r); setAccountOpen(false); })}>
              <Avatar name={team[r]} /><span><b>{roleTitle(r)}</b><small>{team[r]}</small></span><small>{tasks(r)}</small>
            </button>
          ))}
        </div>
      )}
      <hr />
      <Link to="/guide#roles" onClick={() => setAccountOpen(false)}>What each role can do</Link>
      {user.role === 'lead' && <button type="button" onClick={() => { setAccountOpen(false); setRestore(true); }}>Restore sample data</button>}
      <button type="button" onClick={signOut}>Sign out</button>
    </Menu>
    {restore && (
      <Dialog title="Restore the sample data" onClose={() => setRestore(false)}>
        <p>This deletes every incident, message and document in the app and puts the samples back. It cannot be undone.</p>
        <div className="row"><Do kind="danger" work={async () => { if (await run(() => api('POST', '/settings/restore'), 'Sample data restored')) { setRestore(false); for (const k of Object.keys(sessionStorage)) if (k.startsWith('aog-form:')) sessionStorage.removeItem(k); navigate('/'); } }}>Delete everything and restore</Do><button type="button" onClick={() => setRestore(false)}>Keep my data</button></div>
      </Dialog>
    )}
    </>
  );
}
