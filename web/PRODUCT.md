# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Primary (confirmed): potential clients of SystemsSphere, people at aviation companies judging the quality of the work. They arrive cold, read the front page, sign in and work an incident themselves.
Inside the product, the people at work are an AOG desk lead who can do every step, an AOG coordinator, a maintenance reviewer, a duty manager and a read-only management viewer.

## Product Purpose
AOG means "aircraft on ground": an aircraft has a fault and cannot fly until it is fixed. The product follows one grounded aircraft from the first report until it flies again: which part is needed, which supplier to use, when the part arrives and what the customer is told. Success is a visitor who understands the job, takes an aircraft through all nine steps and trusts it as a working system.

## Positioning
Every step has one named owner, AI drafts and reads but never decides, and each statement links to its source.

## Operating Context
Technician notes, supplier emails, release certificates, courier notices, a shared control-desk screen, and phones on the ramp. Times are US Central.

## Capabilities and Constraints
- Report intake from a pasted note, urgency rules, part confirmation, quote requests, reply reading, supplier scoring with adjustable weights, document review, approval with a reason, delivery tracking and delays, customer updates, release record, closing checks, PDF report, history.
- A dashboard that leads to the aircraft, a setup page for suppliers and accounts, and an info mark on every page and step.
- Nine steps on one screen with one main button. Any step can be corrected, and dependent steps are marked to check again. Real time, saved data. No tour, no simulated clock, no autofill.
- React, plain CSS, Node, PostgreSQL. A static Netlify build runs the server in the page.
- Accounts change only through a dropdown in the header, never by themselves. Each task shows who does it.
- Compact sizes in the working screens. Phones must be fully usable.

## Brand Commitments
- Name: AOG Recovery.
- Green with gold. No blue or navy, no grey page background (confirmed by the user).
- References that set the craft bar: https://ayre-aviation.vercel.app/ and https://parts-desk-rust.vercel.app/

## Evidence on Hand
Synthetic aircraft, parts, suppliers and messages only. No testimonials, logos, customer numbers or measured outcomes exist. Never invent them.

## Product Principles
- Say who acts next.
- People decide; the app advises and shows its sources.
- Always say that data is synthetic. Nothing here establishes parts eligibility, conformity or airworthiness.
- Plain words over industry jargon.

## Accessibility & Inclusion
Keyboard use, visible focus, reduced motion, readable contrast, touch targets on phones.
