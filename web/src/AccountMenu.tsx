import { Link, useNavigate } from 'react-router';
import { useState } from 'react';
import { rolesOf } from '../../shared/permissions.js';
import { api, useBusy, useData, useHub, type Role } from './api';
import { roleTitle } from './format';
import { FormDialog } from './FormDialog';
import { Menu } from './Menu';
import { Avatar, Dialog, Do } from './ui';

/** Who is signed in. With quick sign-in this is also the place to switch user. */
export function AccountMenu({ signOut }: { signOut: () => void }) {
  const { state, run, switchTo, accountOpen, setAccountOpen } = useHub();
  const navigate = useNavigate();
  const [restore, setRestore] = useState(false);
  const [secret, setSecret] = useState(false);
  const { data } = useData<any[]>('/incidents');
  const { data: people } = useData<any[]>('/users');
  const [busy, start] = useBusy();
  const { user } = state;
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
          {(people ?? []).map((p) => (
            <button type="button" key={p.id} className="person" aria-pressed={p.id === user.id} disabled={busy}
              onClick={() => start(async () => { if (p.id !== user.id) await switchTo(p.email); setAccountOpen(false); })}>
              <Avatar name={p.name} /><span><b>{roleTitle(p.role)}</b><small>{p.name}</small></span><small>{tasks(p.role)}</small>
            </button>
          ))}
        </div>
      )}
      <hr />
      <Link to="/guide#roles" onClick={() => setAccountOpen(false)}>What each role can do</Link>
      <Link to="/mobile" className="to-mobile">Mobile view</Link>
      <button type="button" onClick={() => { setAccountOpen(false); setSecret(true); }}>Change my password</button>
      {user.role === 'lead' && <button type="button" onClick={() => { setAccountOpen(false); setRestore(true); }}>Restore sample data</button>}
      <button type="button" onClick={signOut}>Sign out</button>
    </Menu>
    {secret && (
      <FormDialog title="Change my password" label="Change password" done="Password changed" onClose={() => setSecret(false)}
        text="Other devices where you are signed in will be signed out." start={{ current: '', password: '', again: '' }}
        fields={[{ key: 'current', label: 'Current password', type: 'password', auto: 'current-password', wide: true }, { key: 'password', label: 'New password', type: 'password', auto: 'new-password', hint: 'At least 10 characters' }, { key: 'again', label: 'New password again', type: 'password', auto: 'new-password' }]}
        check={(v) => (v.password !== v.again ? 'The two new passwords are not the same.' : undefined)}
        work={({ current, password }) => api('POST', '/auth/password', { current, password })} />
    )}
    {restore && (
      <Dialog title="Restore the sample data" onClose={() => setRestore(false)}>
        <p>This deletes every incident, report, message, document and supplier in the app and puts the samples back. Accounts stay. It cannot be undone.</p>
        <div className="row"><Do kind="danger" work={async () => { if (await run(() => api('POST', '/settings/restore'), 'Sample data restored')) { setRestore(false); for (const k of Object.keys(sessionStorage)) if (k.startsWith('aog-form:')) sessionStorage.removeItem(k); navigate('/dashboard'); } }}>Delete everything and restore</Do><button type="button" onClick={() => setRestore(false)}>Keep my data</button></div>
      </Dialog>
    )}
    </>
  );
}
