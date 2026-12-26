import { DOCS, ROLES, STEPS } from '../../shared/rules.js';
import { clock, duration, money } from './util.js';

const NOTICE = 'SYNTHETIC DATA. Illustrative scenario only. Not evidence of conformity, eligibility or airworthiness.';

async function build(draw) {
  // Loaded on first use: it is large, and most visits never make a PDF.
  const { default: PDFDocument } = await import('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 56, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    draw(doc);
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.fontSize(8).fillColor('#a11').text(NOTICE, 56, doc.page.height - 40, { lineBreak: false });
    }
    doc.end();
  });
}

const row = (doc, label, value) => {
  const y = doc.y;
  doc.font('Helvetica').fontSize(9).fillColor('#666').text(label, 56, y, { width: 130 });
  const after = doc.y;
  doc.fontSize(11).fillColor('#111').text(String(value ?? 'Not recorded'), 190, y, { width: 365 });
  doc.y = Math.max(after, doc.y) + 6;
  doc.x = 56;
};

export const sampleDocument = ({ kind, supplier, part, incident, at }) =>
  build((doc) => {
    doc.rect(0, 0, doc.page.width, 12).fill('#ffc400');
    doc.fillColor('#a11').font('Helvetica-Bold').fontSize(11).text('SAMPLE DOCUMENT: NOT A REAL CERTIFICATE', 56, 40);
    doc.fillColor('#111').fontSize(22).text(DOCS[kind], 56, 66).moveDown();
    row(doc, 'Issued by', `${supplier.name}, ${supplier.city} (fictional)`);
    row(doc, 'Part number', part.part_number);
    row(doc, 'Description', part.description);
    row(doc, 'Quantity', part.quantity);
    row(doc, 'Serial number', `SYN-SN-${String(supplier.id * 1000 + part.id)}`);
    row(doc, 'For aircraft', incident.registration);
    row(doc, 'Date', clock(at));
  });

export const incidentReport = (d) =>
  build((doc) => {
    const i = d.incident;
    const heading = (t) => {
      if (doc.y > 660) doc.addPage();
      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(13).fillColor('#111').text(t, 56).moveDown(0.4);
    };
    doc.rect(0, 0, doc.page.width, 12).fill('#ffc400');
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(24).text(`${i.registration}, ${i.station}`, 56, 48);
    doc.font('Helvetica').fontSize(11).fillColor('#555').text(`Incident ${i.ref}. ${i.fault}`).moveDown();
    const end = i.released_at ?? i.closed_at;
    row(doc, 'Status', i.status === 'cancelled' ? 'Cancelled' : STEPS.find(([k]) => k === i.status)[1]);
    row(doc, 'Urgency', i.urgency ?? 'Not set');
    row(doc, 'Grounded', clock(i.grounded_at));
    row(doc, 'Released', i.released_at ? clock(i.released_at) : 'Not yet');
    if (end) row(doc, 'Time on ground', duration((new Date(end) - new Date(i.grounded_at)) / 60000));
    row(doc, 'Release reference', i.release_ref);
    heading('Parts');
    for (const p of d.parts) row(doc, p.part_number, `${p.quantity} x ${p.description}, ${p.status}${p.tracking ? `. ${p.carrier}, tracking ${p.tracking}` : ''}`);
    if (d.approvals.length) {
      heading('Supplier decisions');
      for (const a of d.approvals) {
        row(doc, clock(a.decided_at), `${a.snapshot.supplier} ${a.decision} by ${a.decided_by} at ${money(a.snapshot.price_cents)}, score ${a.snapshot.score}. ${a.reason}`);
      }
    }
    heading('Timeline');
    for (const e of d.events) {
      if (doc.y > 690) doc.addPage();
      row(doc, clock(e.at), `${e.title} (${e.actor}${e.actor_role ? `, ${ROLES[e.actor_role]}` : ''})${e.detail ? `\n${e.detail}` : ''}`);
    }
  });
