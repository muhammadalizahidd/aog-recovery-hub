import { FileText } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { useData, useHub } from '../api';
import { STEP_KEYS } from '../../../shared/flow.js';
import { can } from '../../../shared/permissions.js';
import { ms, span, when } from '../format';
import { GroundLine, type Mark } from '../GroundLine';
import { Title } from '../InfoMark';
import { IncidentFile, useNow } from '../File';
import { StepBar } from '../StepBar';
import { Band, Dialog, Loading, Locked, Urgency } from '../ui';
import { Stage } from '../steps/Stage';
import { ReportStep } from '../steps/ReportStep';
import { PartStep } from '../steps/PartStep';
import { QuotesStep } from '../steps/QuotesStep';
import { DocumentsStep } from '../steps/DocumentsStep';
import { DecisionStep } from '../steps/DecisionStep';
import { UpdateStep } from '../steps/UpdateStep';
import { DeliveryStep } from '../steps/DeliveryStep';
import { ReleaseStep } from '../steps/ReleaseStep';
import { CloseStep } from '../steps/CloseStep';

const SCREENS: Record<string, (p: { d: any }) => React.ReactNode> = {
  report: ReportStep, part: PartStep, quotes: QuotesStep, documents: DocumentsStep, decision: DecisionStep, update: UpdateStep, delivery: DeliveryStep, release: ReleaseStep, close: CloseStep,
};

/** One aircraft and its recovery: the steps on top, the work in the middle, the file beside it. */
export function Incident() {
  const { id, step } = useParams();
  const { data: d, error } = useData(`/incidents/${id}`);
  const [file, setFile] = useState(false);
  const now = useNow();
  if (!d) return <Loading error={error} />;
  const i = d.incident;
  if (!step || !STEP_KEYS.includes(step)) return <Navigate replace to={`/incidents/${id}/${d.steps.find((s: any) => s.current)?.key ?? 'close'}`} />;

  const end = i.released_at ?? i.closed_at;
  const at = end ?? now;
  const ahead = !end && i.rts_eta && ms(i.rts_eta) > ms(now) ? i.rts_eta : null;
  const from = ms(i.grounded_at);
  const to = Math.max(ms(ahead ?? at), from + 3_600_000 * 2);
  const landed = d.parts.length > 0 && d.parts.every((p: any) => p.arrived_at);
  const all: (Mark | false | null)[] = [
    { at: i.grounded_at, label: 'Grounded' },
    i.approved_at && { at: i.approved_at, label: 'Supplier approved' },
    i.part_eta && { at: i.part_eta, label: landed ? 'Part arrived' : 'Part due' },
    ahead ? { at: ahead, label: 'Back in service, estimated' } : i.released_at && { at: i.released_at, label: 'Released' },
  ];
  const marks = all.filter((m): m is Mark => Boolean(m)).map((m) => ({ ...m, time: when(m.at, now) }));
  const mine = d.steps.find((s: any) => s.key === step);
  const Screen = SCREENS[step];
  return (
    <div className="incident">
      <Band className="deep">
        <div className="title">
          <div>
            <Title about="incident" className="reg">{i.registration}</Title>
            <p className="lead">{i.station}. {i.fault}.</p>
            <p className="quiet"><Urgency level={i.urgency} /> {i.next_flight ? `${i.next_flight}${i.next_flight_at ? ` at ${when(i.next_flight_at, now)}` : ''}` : 'No flight recorded'}{i.passengers != null ? `, ${i.passengers} passengers` : ''}</p>
          </div>
          <p className="elapsed"><b>{span(i.grounded_at, at)}</b><span>{end ? 'on the ground in total' : 'on the ground'}</span></p>
        </div>
        <GroundLine from={from} to={to} start={i.grounded_at} now={at} end={ahead} done={Boolean(end)} marks={marks} label={marks.map((m) => `${m.label} ${m.time}`).join(', ')} />
      </Band>
      <StepBar d={d} step={step} />
      <button type="button" className="file-open" onClick={() => setFile(true)}><FileText aria-hidden="true" />Incident file</button>
      <div className="workspace">
        {mine.first ? <Preview key={step} d={d} step={step} first={mine.first} /> : <Screen key={step} d={d} />}
        <aside aria-label="Incident file"><h2>Incident file</h2><IncidentFile d={d} /></aside>
      </div>
      {file && <Dialog title="Incident file" side onClose={() => setFile(false)}><IncidentFile d={d} /></Dialog>}
    </div>
  );
}

/** A later step, opened early: what it is for, and what it is waiting for. */
const Preview = ({ d, step, first }: { d: any; step: string; first: string }) => (
  <Stage step={step} d={d}><p className="settled"><b>Not started.</b> {first}</p></Stage>
);

/** Step 1 of an incident that does not exist yet. */
export function NewIncident() {
  const { state } = useHub();
  const [params] = useSearchParams();
  const report = Number(params.get('report')) || undefined;
  return (
    <div className="incident">
      <Band className="deep"><Title about="new">Report a grounded aircraft</Title><p className="lead">{report ? 'The note has been read for you. Check the details, then open the incident.' : 'Paste the technician’s note, or fill in the form yourself.'}</p></Band>
      <StepBar step="report" />
      <div className="workspace alone">{can(state.user.role, 'createIncident') ? <ReportStep key={report} reportId={report} /> : <section className="stage"><div className="stage-body"><Locked perm="createIncident" /><Link to="/">Back to all aircraft</Link></div></section>}</div>
    </div>
  );
}
