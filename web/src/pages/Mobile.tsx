import { ArrowLeft } from 'lucide-react';
import { Link, Navigate } from 'react-router';

/** Shown inside the phone of the page below, or of another page of this site. */
export const inPhone = window.self !== window.top;

/** A real phone is its own frame, so there the app opens as it is. */
const small = () => matchMedia('(max-width: 500px), (pointer: coarse) and (max-height: 500px)').matches;

/** The whole app on a phone. The screen is a window as wide as a phone, so the app shows its phone layout and works in full. */
export function Mobile() {
  if (inPhone || small()) return <Navigate to="/" replace />;
  return (
    <main className="mobile">
      <h1 className="sr">Mobile view</h1>
      <Link to="/" className="button"><ArrowLeft aria-hidden="true" />Desktop view</Link>
      <div className="handset"><iframe src="/" title="AOG Recovery on a phone" /></div>
    </main>
  );
}
