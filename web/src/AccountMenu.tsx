import { Link } from 'react-router';
import { ROLES } from '../../shared/rules.js';
import { useBusy, useData, useHub, type Role } from './api';
import { roleTitle } from './format';
import { Menu } from './Menu';
import { Avatar } from './ui';

/** Who is signed in. In demo mode this is also the one place to act as someone else. */
export function AccountMenu({ signOut }: { signOut: () => void }) {
  const { state, switchTo, accountOpen, setAccountOpen } = useHub();
  const { data } = useData<any[]>('/incidents');
  const [busy, start] = useBusy();
  const { user, team } = state;
  const tasks = (r: Role) => {
    const n = (data ?? []).filter((i) => i.next.role === r).length;
    return r === 'viewer' ? 'Read only' : n ? `${n} task${n === 1 ? '' : 's'}` : 'No tasks';
  };
  return (
    <Menu title="Role and account" auto="role-menu" open={accountOpen} setOpen={setAccountOpen}
      label={<><Avatar name={user.name} /><span className="who"><b>{roleTitle(user.role)}</b><small>{user.name}</small></span></>}>
      {state.demo && (
        <div role="group" aria-label="Change role">
          <h3>Change role</h3>
          {(Object.keys(ROLES) as Role[]).map((r) => (
            <button type="button" key={r} className="person" data-auto={`role-${r}`} aria-pressed={r === user.role} disabled={busy}
              onClick={() => start(async () => { if (r !== user.role) await switchTo(r); setAccountOpen(false); })}>
              <Avatar name={team[r]} /><span><b>{roleTitle(r)}</b><small>{team[r]}</small></span><small>{tasks(r)}</small>
            </button>
          ))}
        </div>
      )}
      <hr />
      <Link to="/guide#roles" onClick={() => setAccountOpen(false)}>What each role can do</Link>
      <button type="button" onClick={signOut}>Sign out</button>
    </Menu>
  );
}
