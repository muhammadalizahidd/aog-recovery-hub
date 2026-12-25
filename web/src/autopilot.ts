import { FLOW, stepIndex } from '../../shared/flow.js';
import { api, type Role } from './api';
import { roleName } from './format';
import { explain, hidePointer, hideTip, scrollToY, tap } from './pointer';

// Carries out the steps of a recovery on the real screen, so that the audience can follow it.
// A pointer moves to each control, a label says what it does and why, then the control is clicked.
// Screens are changed by clicking the same menus, tabs and links that a person would use.
// Controls are found by their data-auto attribute.

type Pilot = {
  go: (path: string) => void;
  role: () => Role;
  refresh: () => Promise<void>;
  handover: (role: Role, step: string) => void;
  say: (text: string, bad?: boolean) => void;
  /** Shown in the clock bar while the step runs. */
  caption: (title: string, detail: string) => void;
  stopped: () => boolean;
};
export class Stopped extends Error {}

/** How long labels and pauses last. Raise it to give the audience more time to read, lower it to go faster. */
const PACE = 1;
const ON_SUPPLIERS = ['read_quote', 'review_docs', 'approve', 'blocked'];

let runs = 0;
/** Runs the demo, step after step, until it is stopped or the incident is closed. */
export async function runDemo(p: Pilot) {
  const mine = ++runs;
  try {
    while (await step(p));
  } finally {
    // A newer run may already be using the pointer.
    if (mine === runs) hidePointer();
  }
}

/** One step. Resolves to false when there is nothing more to do. */
async function step(p: Pilot): Promise<boolean> {
  const wait = async (ms: number) => {
    // In short slices, so that Stop works at once.
    const end = performance.now() + ms;
    do {
      await new Promise((r) => setTimeout(r, Math.min(60, Math.max(0, end - performance.now()))));
      if (p.stopped()) throw new Stopped();
    } while (performance.now() < end);
  };
  const pause = (ms: number) => wait(ms * PACE);
  let title = '';
  /** Name the step, then say what is happening in it. */
  const tell = (detail: string, step = title) => p.caption(title = step, detail);
  const until = async <T,>(what: string, test: () => T | Promise<T>, ms = 9000): Promise<NonNullable<T>> => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(80)) {
      const found = await test();
      if (found) return found as NonNullable<T>;
    }
    throw new Error(`The demo could not find ${what}. Carry on by hand, or choose Start demo again`);
  };
  const look = (auto: string) => document.querySelector<HTMLElement>(`[data-auto="${auto}"]:not(:disabled)`);
  const find = (auto: string, ms?: number) => until('the next control', () => look(auto), ms);
  /** Point at something and explain it, without clicking. */
  const show = async (el: HTMLElement, head: string, why: string) => {
    tell(head);
    await explain(el, head, why, wait, PACE);
  };
  const click = async (get: () => HTMLElement | null, head: string, why: string) => {
    const el = await until('the next control', get);
    await show(el, head, why);
    // The page may have been drawn again while the label was being read.
    const now = await until('the next control', get);
    await tap(now, wait);
    now.click();
    await pause(700);
  };
  const press = async (auto: string, why: string, head?: string) => {
    const el = await find(auto);
    await click(() => look(auto), head ?? `Click "${el.innerText.trim()}"`, why);
  };
  const autofill = async (auto: string, why: string) => {
    await press(auto, why);
    await pause(2200);
  };
  const toTop = () => { hideTip(); return scrollToY(0, wait); };
  /** Change to the person who does this step, in the menu at the top, and say why. */
  const become = async (role: Role | null, task: string) => {
    if (!role || p.role() === role) return;
    await toTop();
    if (!look(`role-${role}`)) await press('role-menu', `This step is for the ${roleName(role)}, so the demo changes the user.`, 'Open the user menu');
    const name = (await find(`role-${role}`)).querySelector('span small')?.textContent ?? '';
    await press(`role-${role}`, `They are the ${roleName(role)}.`, `Choose ${name}`);
    await until('the new role', () => p.role() === role && !look(`role-${role}`));
    p.handover(role, task);
    await pause(3600);
  };
  const load = (id: number) => api('GET', `/incidents/${id}`);
  const here = () => window.location.pathname;
  const link = (path: string, inside: string) => () =>
    [...document.querySelectorAll<HTMLElement>(`${inside} a[href="${path}"]`)].find((a) => a.offsetParent) ?? null;
  /** Go to a screen by clicking the links that lead there. */
  const open = async (path: string) => {
    const incident = /^\/incidents\/\d+/.exec(path)?.[0];
    if (here() !== path && !(incident && here().startsWith(incident))) {
      const target = incident ?? path;
      if (!link(target, 'main')() && here() !== '/' && link('/', '.main-nav')()) await click(link('/', '.main-nav'), 'Open "Aircraft"', 'This is the list of aircraft on the ground.');
      await until('the link', link(target, 'main'), 2500).catch((e) => { if (e instanceof Stopped) throw e; });
      if (link(target, 'main')()) await click(link(target, 'main'), incident ? 'Open this aircraft' : 'Open the report form', incident ? 'Its next step is waiting.' : 'Every recovery starts with a report.');
      else p.go(target);
      await until('the page', () => here() === target);
    }
    if (incident) await until('the incident', () => document.querySelector('.incident .tabs'));
    if (here() !== path) {
      const suppliers = path.endsWith('/suppliers');
      await click(link(path, '.tabs'), suppliers ? 'Open the "Suppliers" tab' : 'Open "Steps and updates"', suppliers ? 'Supplier replies are read and compared here.' : 'The steps and the customer update are here.');
      await until('the page', () => here() === path);
    }
    await until('the page', () => document.querySelector('main h1'));
    await pause(500);
  };
  const screen = (id: number, n: any, i: any) => `/incidents/${id}${ON_SUPPLIERS.includes(n.key) || (n.key === 'wait' && !i.part_eta) ? '/suppliers' : ''}`;
  /** Finish on the screen where the next step happens, as the person who does it. */
  const showNext = async (id: number) => {
    await pause(1200);
    const d = await load(id);
    if (d.next.key === 'done') {
      await open(`/incidents/${id}`);
      await toTop();
      await show(document.querySelector<HTMLElement>('main h1')!, 'The incident is closed', 'All the steps are done, and the record is kept in the history.');
      return false;
    }
    await toTop();
    await become(d.next.role, d.next.text);
    await open(screen(id, d.next, d.incident));
    const band = await until('the next step', () => document.querySelector<HTMLElement>('.next'));
    const s = FLOW[stepIndex(d.next, d.incident)];
    tell('', s?.title ?? title);
    await show(band, `Next: ${s?.title ?? d.next.text}`, s?.why ?? '');
    return true;
  };

  // Which incident: the one on screen, else the Dallas story, else a new report.
  const { pathname } = window.location;
  let id = Number(/^\/incidents\/(\d+)/.exec(pathname)?.[1]) || 0;
  if (!id && pathname !== '/new') {
    const list = await api<any[]>('GET', '/incidents');
    id = list.find((i) => i.registration === 'N0472R')?.id ?? 0;
    if (!id) {
      const { history } = await api('GET', '/summary');
      if (history.some((h: any) => h.registration === 'N0472R' && h.station === 'Dallas')) {
        p.say('The story is finished. Choose Start over to run it again.');
        return false;
      }
    }
  }

  if (!id) {
    tell('Reading the technician\'s note', FLOW[0].title);
    await become('coordinator', 'Report the grounded aircraft.');
    if (here() !== '/new') await open('/new');
    const note = (await find('note')) as HTMLTextAreaElement;
    await pause(600);
    if (!note.value.trim()) await press('sample-note', 'This puts in a sample message from a technician.');
    await until('the note', () => note.value.trim());
    await show(note, 'A technician has sent this note', 'It says which aircraft is grounded, where, and what is wrong.');
    if (!document.querySelector('.filled')) await press('read-note', 'The AI finds the details in the note.');
    const form = await until('the note details', () => document.querySelector<HTMLElement>('.filled'), 60_000);
    await show(form, 'The form fills in', `Each detail comes from the note.${form.querySelector('.flag') ? ' A red box means that the note did not say it.' : ''}`);
    const source = document.querySelector<HTMLElement>('.reading');
    if (source) await show(source, 'Check the source', 'Each statement shows the words that it came from.');
    if (look('fill-intake')) await autofill('fill-intake', 'This fills the empty boxes with sample data.');
    await press('open-incident', 'The recovery starts, and the whole team can see it.');
    id = await until('the new incident', () => Number(/^\/incidents\/(\d+)/.exec(window.location.pathname)?.[1]));
    return showNext(id);
  }

  const d = await load(id);
  const n = d.next;
  if (n.key === 'done') {
    p.say(`${n.text} Choose Start over to run the story again.`);
    return false;
  }
  tell(n.role ? `Step for the ${roleName(n.role)}` : 'Waiting', FLOW[stepIndex(n, d.incident)]?.title ?? n.text);
  await become(n.role, n.text);
  await open(screen(id, n, d.incident));

  switch (n.key) {
    case 'add_part':
      await autofill('fill-part', 'This fills in a sample part.');
      await press('add-part', 'The part joins the list for this aircraft.');
      break;
    case 'triage':
      await show(await until('the levels', () => document.querySelector<HTMLElement>('.segments label:has(:checked)')), `The app suggests ${d.suggested.level}`, `${d.suggested.rule}. A person can choose another level.`);
      await press('set-urgency', 'The coordinator accepts the level.');
      break;
    case 'confirm_part': await press('confirm-part', 'The reviewer has checked that this is the right part number.'); break;
    case 'send_requests': {
      await press('choose-suppliers', 'This opens the part and the suppliers that sell it.');
      const list = (await find('send-requests')).closest('section');
      if (list) await show(list, 'Suppliers to ask', 'The ticked suppliers get the same request, with a deadline.');
      await press('send-requests', 'The requests go out. In this demo no real email is sent.');
      await press('compare', 'This goes to the page where the replies arrive.');
      break;
    }
    case 'read_quote': {
      if (look(`read-${n.request_id}`)) await press(`read-${n.request_id}`, 'The AI takes the price, time and other values out of the email.');
      const reader = (await until('the quote', () => look(`confirm-${n.request_id}`), 60_000)).closest<HTMLElement>('.reader')!;
      await show(reader, 'Compare the values with the email', 'The email is next to the form, so that a person can check each value.');
      await press(`confirm-${n.request_id}`, 'The values are right, so this quote now counts.');
      break;
    }
    case 'review_docs': await press(`review-${n.quote_id}`, 'The reviewer has read the documents for this part.'); break;
    case 'approve':
      await show((await find('approve')).closest('article')!, 'The best option that can be approved', 'Its documents are complete and reviewed. The bars show how it scored.');
      await press('approve', 'This opens a window for the reason.');
      await autofill('fill-reason', 'Every decision needs a reason. This fills in a sample one.');
      await press('decide', 'The decision, the score and the reason are recorded.');
      break;
    case 'blocked':
      if (!look('ask-documents')) throw new Error('No supplier can be approved yet. Ask another supplier on the Parts page');
      await press('ask-documents', 'A document is missing, so the team asks the supplier for it.');
      break;
    case 'approve_update':
      await show(await until('the draft', () => document.querySelector<HTMLElement>('#update .draft')), 'Read the draft for the customer', 'The labels show where each statement came from.');
      await press('send-update', 'The manager has read it. In this demo no real email is sent.');
      break;
    case 'receive': await press('receive', 'The reviewer has compared the delivered part with the order.'); break;
    case 'release':
      await autofill('fill-release', 'This fills in a sample reference. Qualified staff release the aircraft outside this app.');
      await press('release', 'The app records the reference and the time.');
      break;
    case 'draft_final': await press('draft-final', 'This prepares the last message for the customer.'); break;
    case 'close': await press('close', 'Every check has passed, so the coordinator closes it.'); break;
    case 'actions': {
      const a = d.actions.find((x: any) => !x.done_at);
      await become(a.owner_role, `${a.title}.`);
      await press(`done-${a.id}`, `${a.title}.`);
      await until('the finished action', async () => (await load(id)).actions.find((x: any) => x.id === a.id).done_at);
      break;
    }
    case 'wait': {
      // Let the clock run on screen until something happens to this aircraft.
      const clock = document.querySelector<HTMLElement>('.dock p')!;
      await show(clock, 'Nobody needs to act now', `The team waits for ${d.incident.part_eta ? 'the courier' : 'the suppliers'}. The clock runs until something happens.`);
      hideTip();
      let event = '';
      const minutes = d.incident.part_eta ? 60 : 5;
      for (let turns = 0; ; turns++) {
        if (turns > 300) throw new Error('Nothing is scheduled for this aircraft. Open the incident to see what it needs');
        const r = await api('POST', '/sim/advance', { minutes, stop: true, incident_id: id });
        await p.refresh();
        if (r.stopped) {
          event = r.event ?? '';
          break;
        }
        await pause(260);
      }
      if (event) await show(clock, 'Something happened', `${event.replace(/\.$/, '')}.`);
      return showNext(id);
    }
    default: throw new Error('This step needs you. Fill in the panel, then choose Start demo again');
  }
  if (n.key !== 'actions') await until('the result', async () => JSON.stringify((await load(id)).next) !== JSON.stringify(n), 60_000);
  return showNext(id);
}
