import { Link } from 'react-router';
import { useData } from '../api';
import { useNow } from '../File';
import { when } from '../format';
import { Title } from '../InfoMark';
import { Band, Loading, Urgency } from '../ui';

const COLUMNS: [string, string[], string][] = [
  ['To confirm', ['needed'], 'part'], ['Ready to ask', ['confirmed'], 'quotes'], ['Quotes and decision', ['quoted'], ''],
  ['Ordered', ['ordered'], 'delivery'], ['On its way', ['dispatched', 'arrived'], 'delivery'], ['Received', ['received'], 'delivery'],
];

export function Parts() {
  const { data, error } = useData<any[]>('/parts');
  const now = useNow();
  if (!data) return <Loading error={error} />;
  return (
    <>
      <Band><Title about="parts">Parts we need</Title>
      <p className="lead">Each card is one part for one grounded aircraft. It moves from stage to stage as the team works. Select a card to continue with it, or to change the part.</p></Band>
      <div className="scroll">
        <div className="lanes">
          {COLUMNS.map(([label, keys, step]) => {
            const parts = data.filter((p) => keys.includes(p.status));
            return (
              <section key={label} className={parts.length ? '' : 'empty'}>
                <h2>{label} <span>{parts.length}</span></h2>
                {parts.map((p) => (
                  <Link key={p.id} className="button part" to={`/incidents/${p.incident_id}/${step}`}>
                    <b className="mono">{p.part_number}</b>
                    <span>{p.quantity} × {p.description}</span>
                    <span>{p.registration}, {p.station}</span>
                    <Urgency level={p.urgency} />
                    <small>{p.problem ? <em>{p.problem}</em> : p.status === 'arrived' ? 'At the aircraft, to be checked' : p.eta && p.status !== 'received' ? `Due ${when(p.eta, now)}` : p.status === 'quoted' ? `${p.quoted} open quote${p.quoted === 1 ? '' : 's'} from ${p.asked} suppliers` : ''}</small>
                  </Link>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
