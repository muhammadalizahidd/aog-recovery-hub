import { useEffect, useState } from 'react';
import { ArrowLeft, BatteryFull, Signal, Wifi } from 'lucide-react';
import { Link, Navigate } from 'react-router';

/** Shown inside the phone of the page below, or of another page of this site. */
export const inPhone = window.self !== window.top;

/** A real phone is its own frame, so there the app opens as it is. */
const small = () => matchMedia('(max-width: 500px), (pointer: coarse) and (max-height: 500px)').matches;

/** The outer size of the drawn phone, the same as in workspace.css. It keeps its shape and is scaled as a whole. */
const PHONE = { width: 405, height: 842 };
const fit = () => {
  const at = (room: number) => Math.max(0.5, Math.min(1.5, room / PHONE.height, (innerWidth - 40) / PHONE.width));
  const beside = at(innerHeight - 28);
  // Where the link back has no room beside the phone, it stands above it.
  return (innerWidth - PHONE.width * beside) / 2 > 160 ? beside : at(innerHeight - 124);
};
const time = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The whole app on a phone. The screen is a window as wide as a phone, so the app shows its phone layout and works in full. */
export function Mobile() {
  const [scale, setScale] = useState(fit);
  const [clock, setClock] = useState(time);
  useEffect(() => {
    const on = () => setScale(fit());
    const tick = setInterval(() => setClock(time()), 5000);
    addEventListener('resize', on);
    return () => { removeEventListener('resize', on); clearInterval(tick); };
  }, []);
  if (inPhone || small()) return <Navigate to="/" replace />;
  return (
    <main className="mobile">
      <h1 className="sr">Mobile view</h1>
      <Link to="/" className="button"><ArrowLeft aria-hidden="true" />Desktop view</Link>
      <div className="handset-room" style={{ width: PHONE.width * scale, height: PHONE.height * scale }}>
        <div className="handset" style={{ scale: String(scale) }}>
          <i className="keys" aria-hidden="true" />
          <div className="handset-screen">
            <div className="handset-status" aria-hidden="true"><span>{clock}</span><i /><span><Signal /><Wifi /><BatteryFull /></span></div>
            <iframe src="/" title="AOG Recovery on a phone" />
          </div>
        </div>
      </div>
    </main>
  );
}
