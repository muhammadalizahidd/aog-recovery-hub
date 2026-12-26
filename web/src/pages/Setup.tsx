import { useState } from 'react';
import { ROLES } from '../../../shared/rules.js';
import { ROLE_INFO, can } from '../../../shared/permissions.js';
import { api, useData, useHub, type Role } from '../api';
import { useNow } from '../File';
import { roleTitle, when } from '../format';
import { Confirm, FormDialog } from '../FormDialog';
import { Title } from '../InfoMark';
import { Avatar, Band, Do, Loading, Locked } from '../ui';

type Ask = { kind: 'supplier' | 'person' | 'drop-supplier' | 'drop-person'; row?: any };

/** The lists behind the work: suppliers, accounts, and who changed them. */
export function Setup() {
  const { state, run } = useHub();
  const { data: suppliers, error } = useData<any[]>('/suppliers');
  const { data: people } = useData<any[]>('/users');
  const { data: history } = useData<any[]>('/history');
  const [ask, setAsk] = useState<Ask>();
  const [query, setQuery] = useState('');
  const now = useNow();
  if (!suppliers || !people) return <Loading error={error} />;
  const buys = can(state.user.role, 'manageSuppliers');
  const hires = can(state.user.role, 'manageUsers');
  const close = () => setAsk(undefined);
  const active = suppliers.filter((s) => !s.removed_at);
  const gone = suppliers.filter((s) => s.removed_at);
  const shown = active.filter((s) => `${s.name} ${s.city} ${s.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  const row = ask?.row;
  return (
    <div className="setup">
      <Band><Title about="setup">Setup</Title>
        <p className="lead">The suppliers that the desk can ask, and the people who can sign in.</p></Band>

      <section className="sheet" aria-labelledby="suppliers-title">
        <div className="head"><h2 id="suppliers-title">Suppliers <span>{active.length}</span></h2>
          <div className="row"><input type="search" aria-label="Search the suppliers" placeholder="Name or city" value={query} onChange={(e) => setQuery(e.target.value)} />
            {buys && <button type="button" className="solid" onClick={() => setAsk({ kind: 'supplier' })}>Add a supplier</button>}</div></div>
        {!buys && <Locked perm="manageSuppliers" />}
        <table className="records">
          <thead><tr><th>Supplier</th><th>Asked</th><th>Answered</th><th>Ordered</th>{buys && <th><span className="sr">Change</span></th>}</tr></thead>
          <tbody>{shown.map((s) => (
            <tr key={s.id}>
              <td><b>{s.name}</b><small>{s.city}, {s.email}</small></td>
              <td data-label="Asked">{s.asked}</td><td data-label="Answered">{s.quoted}</td><td data-label="Ordered">{s.ordered}</td>
              {buys && <td><button type="button" className="plain" aria-label={`Edit ${s.name}`} onClick={() => setAsk({ kind: 'supplier', row: s })}>Edit</button>
                <button type="button" className="plain" aria-label={`Remove ${s.name}`} onClick={() => setAsk({ kind: 'drop-supplier', row: s })}>Remove</button></td>}
            </tr>
          ))}</tbody>
        </table>
        {!shown.length && <p className="quiet">{active.length ? 'Nothing matches that search.' : 'No suppliers yet. Add one before asking for quotes.'}</p>}
        {gone.length > 0 && (
          <details><summary>{gone.length} removed</summary>
            <ul className="lines">{gone.map((s) => <li key={s.id}><span>{s.name}<br /><small>{s.city}. Its earlier quotes stay on record.</small></span>{buys && <Do aria-label={`Put back ${s.name}`} work={() => run(() => api('POST', `/suppliers/${s.id}/restore`), 'Supplier put back')}>Put back</Do>}</li>)}</ul></details>
        )}
      </section>

      <section className="sheet" aria-labelledby="people-title">
        <div className="head"><h2 id="people-title">People <span>{people.length}</span></h2>{hires && <button type="button" className="solid" onClick={() => setAsk({ kind: 'person' })}>Add a person</button>}</div>
        {!hires && <Locked perm="manageUsers" />}
        <ul className="lines staff">{people.map((u) => (
          <li key={u.id}><Avatar name={u.name} />
            <span><b>{u.name}</b>{u.id === state.user.id && <i className="you">You</i>}<br /><small>{u.email}</small></span>
            <span><b>{roleTitle(u.role)}</b><br /><small>{ROLE_INFO[u.role as Role].job}</small></span>
            {hires && <span><button type="button" className="plain" aria-label={`Edit ${u.name}`} onClick={() => setAsk({ kind: 'person', row: u })}>Edit</button>
              {u.id !== state.user.id && <button type="button" className="plain" aria-label={`Remove ${u.name}`} onClick={() => setAsk({ kind: 'drop-person', row: u })}>Remove</button>}</span>}
          </li>
        ))}</ul>
      </section>

      <section className="sheet" aria-labelledby="changes-title">
        <h2 id="changes-title">Changes to these lists</h2>
        <p className="quiet">Who changed suppliers, accounts and reports. What happens to an aircraft is in the history of its own incident.</p>
        {history?.length ? <ul className="lines log">{history.map((e) => <li key={e.id}><span><b>{e.title}</b>{e.detail && <><br /><small>{e.detail}</small></>}</span><span className="quiet">{e.actor}, {when(e.at, now)}</span></li>)}</ul> : <p>Nothing has been changed yet.</p>}
      </section>

      {ask?.kind === 'supplier' && (
        <FormDialog title={row ? `Edit ${row.name}` : 'Add a supplier'} label={row ? 'Save' : 'Add supplier'} done={row ? 'Supplier saved' : 'Supplier added'} onClose={close}
          fields={[{ key: 'name', label: 'Name', wide: true, max: 80 }, { key: 'city', label: 'City', max: 80 }, { key: 'email', label: 'Email', type: 'email', hint: 'Ends in .example, so it cannot reach a real company', max: 120 }]}
          start={{ name: row?.name ?? '', city: row?.city ?? '', email: row?.email ?? '' }}
          work={(v) => (row ? api('PATCH', `/suppliers/${row.id}`, v) : api('POST', '/suppliers', v))} />
      )}
      {ask?.kind === 'person' && (
        <FormDialog title={row ? `Edit ${row.name}` : 'Add a person'} label={row ? 'Save' : 'Add person'} done={row ? 'Account saved' : 'Account added'} onClose={close}
          fields={[{ key: 'name', label: 'Name', max: 80 }, { key: 'email', label: 'Email', type: 'email', max: 120 },
            { key: 'role', label: 'Role', wide: true, options: Object.entries(ROLES) as [string, string][], disabled: row?.id === state.user.id, hint: row?.id === state.user.id ? 'Another manager has to change your own role' : undefined },
            { key: 'password', label: row ? 'New password' : 'Password', type: 'password', auto: 'new-password', wide: true, optional: Boolean(row), hint: row ? 'Leave this empty to keep the current one' : 'At least 10 characters' }]}
          start={{ name: row?.name ?? '', email: row?.email ?? '', role: row?.role ?? 'coordinator', password: '' }}
          work={({ password, ...v }) => (row ? api('PATCH', `/users/${row.id}`, { ...v, ...(password && { password }) }) : api('POST', '/users', { ...v, password }))} />
      )}
      {ask?.kind === 'drop-supplier' && <Confirm title={`Remove ${row.name}`} label="Remove supplier" done="Supplier removed" onClose={close} work={() => api('DELETE', `/suppliers/${row.id}`)}
        text={row.asked ? 'It can no longer be asked for quotes. Its earlier quotes and orders stay on record, and you can put it back.' : 'It was never asked for a quote, so it is deleted for good.'} />}
      {ask?.kind === 'drop-person' && <Confirm title={`Remove ${row.name}`} label="Remove account" done="Account removed" onClose={close} work={() => api('DELETE', `/users/${row.id}`)}
        text="They are signed out at once and cannot sign in again. Their name stays in the history of the work they did." />}
    </div>
  );
}
