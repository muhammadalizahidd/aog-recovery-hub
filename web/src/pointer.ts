// The visible hand of the demo: a pointer that glides to a control, a label that says what it is
// doing and why, and a ring when it clicks. It never takes input, and it is hidden from screen
// readers because the clock bar announces the same text.

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Where the page starts, below the bars that stay at the top. */
const ceiling = () => {
  const tabs = document.querySelector<HTMLElement>('.tabs');
  const stuck = tabs && getComputedStyle(tabs).position === 'sticky' ? tabs.offsetHeight : 0;
  return (document.querySelector<HTMLElement>('.top')?.offsetHeight ?? 0) + stuck + 14;
};
type Wait = (ms: number) => Promise<void>;

const layer = document.createElement('div');
layer.className = 'demo-guide';
layer.popover = 'manual';
layer.setAttribute('aria-hidden', 'true');
layer.innerHTML = '<div class="demo-tip"><b></b><span></span></div><div class="demo-pointer"><i></i><svg viewBox="0 0 24 24"><path d="M4 2.500 20 11.200 12.700 13.200 9.200 20.500Z"/></svg></div>';
const tip = layer.firstElementChild as HTMLElement;
const hand = layer.lastElementChild as HTMLElement;
let at = { x: 0, y: 0 };
let above: Element | null = null;

/** Show the layer above everything, including a dialog that opened since the last move. */
function raise() {
  const dialog = document.querySelector('dialog[open]');
  if (!layer.isConnected) document.body.append(layer);
  const open = layer.matches(':popover-open');
  if (open && dialog === above) return;
  if (open) layer.hidePopover();
  else {
    at = { x: innerWidth / 2, y: innerHeight - 60 };
    hand.style.transitionDuration = '0ms';
    hand.style.translate = `${at.x}px ${at.y}px`;
  }
  layer.showPopover();
  above = dialog;
  hand.getBoundingClientRect();
}

/** Space kept free at the bottom for the clock bar. */
const floor = () => innerHeight - (document.querySelector('.dock')?.getBoundingClientRect().height ?? 0) - 28;

export async function scrollToY(y: number, wait: Wait) {
  const from = scrollY;
  const to = Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight));
  if (Math.abs(to - from) < 4) return;
  const time = calm() ? 0 : Math.min(1500, 600 + Math.abs(to - from));
  for (const start = performance.now(); performance.now() - start < time; await wait(12)) {
    const t = (performance.now() - start) / time;
    window.scrollTo(0, from + (to - from) * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2));
  }
  window.scrollTo(0, to);
}

/** Bring a control into view, only when it is not in view already. */
async function reveal(el: HTMLElement, wait: Wait) {
  if (el.closest('.dock, .top')) return;
  const r = el.getBoundingClientRect();
  if (el.closest('dialog')) {
    if (r.top > 10 && r.bottom < innerHeight - 10) return;
    el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
    return wait(800);
  }
  const HEADER = ceiling();
  const room = floor() - HEADER;
  if (r.top >= HEADER && r.bottom <= floor() - 60) return;
  await scrollToY(scrollY + r.top - HEADER - (r.height < room ? (room - r.height) / 2 : 8), wait);
}

function place(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const big = r.height > 130;
  const HEADER = ceiling();
  return { x: Math.min(r.right - 14, r.left + (big ? Math.min(r.width * 0.5, 320) : r.width * 0.62)), y: big ? Math.max(HEADER + 30, Math.min(r.top + 56, floor() - 40)) : r.top + r.height * 0.6 };
}

async function glide(el: HTMLElement, wait: Wait) {
  for (let tries = 0; tries < 3; tries++) {
    const to = place(el);
    const far = Math.hypot(to.x - at.x, to.y - at.y);
    if (far < 3) return;
    const time = calm() ? 0 : tries ? 200 : Math.min(1300, 550 + far * 0.8);
    hand.style.transitionDuration = `${time}ms`;
    hand.style.translate = `${to.x}px ${to.y}px`;
    at = to;
    await wait(time + 40);
  }
}

function label(el: HTMLElement, title: string, detail: string) {
  tip.children[0].textContent = title;
  tip.children[1].textContent = detail;
  const r = el.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = tip;
  const bar = Boolean(el.closest('.dock'));
  const bottom = bar || el.closest('dialog') ? innerHeight - 8 : floor();
  // Below the control, else above it, else over the lower edge of a large area.
  const y = !bar && r.bottom + 24 + h < bottom ? r.bottom + 24 : r.top - h - 18 > 8 ? r.top - h - 18 : bottom - h - 8;
  tip.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12))}px`;
  tip.style.top = `${y}px`;
  tip.classList.add('on');
}

export const hideTip = () => tip.classList.remove('on');
export function hidePointer() {
  hideTip();
  if (layer.matches(':popover-open')) layer.hidePopover();
  above = null;
}

/** Glide to something, ring it and explain it for as long as it takes to read. */
export async function explain(el: HTMLElement, title: string, detail: string, wait: Wait, pace: number) {
  hideTip();
  await reveal(el, wait);
  raise();
  await glide(el, wait);
  label(el, title, detail);
  el.setAttribute('data-pointing', '');
  try {
    await wait(Math.min(6000, 1100 + (title.length + detail.length) * 38) * pace);
  } finally {
    el.removeAttribute('data-pointing');
  }
}

/** The press itself: the pointer dips and a ring spreads from it. */
export async function tap(el: HTMLElement, wait: Wait) {
  hand.classList.remove('tap');
  hand.getBoundingClientRect();
  hand.classList.add('tap');
  el.setAttribute('data-pressed', '');
  await wait(420);
  el.removeAttribute('data-pressed');
  hideTip();
}
