# PRD: US AOG Recovery Coordination Hub

| | |
|---|---|
| Version | 0.2, updated for the chosen stack |
| Date | 25 December 2026 |
| Stage | Implemented demo |
| Source | Project 02 of the client's "Aviation AI & Operations Portfolio" brief, 24 December 2026 |

> **Illustrative demo.** The operator, aircraft, parts, suppliers and messages described here are fictional. The product does not establish parts eligibility, conformity or airworthiness.

The client's brief is short, so this document fills gaps with assumptions. Requirements are marked **Brief** when the client asked for them and **Assumed** when we added them. Assumed items need the client's agreement.

## 1. Summary

AOG means "aircraft on ground": an aircraft has a fault and cannot fly until it is fixed. Each hour on the ground can mean cancelled flights, stranded passengers and lost revenue. Getting it flying again often depends on finding one part quickly.

Today that work is spread across phone calls, emails and spreadsheets. The hub puts it in one place. A coordinator opens an incident, records the part needed, asks suppliers for quotes, compares the replies, gets one approved, tracks delivery and keeps everyone informed until the incident is closed.

AI reads the messages, points out what is missing and drafts updates. People make every decision.

## 2. Goals and limits

### Goals

1. Show one AOG incident from opening to closure in a live, clickable app.
2. Show that supplier ranking follows visible rules, not an unexplained AI opinion.
3. Show that AI output links to its sources and needs human approval before it is used.
4. Give the client a demo that a presenter can run in about five minutes and reset in one click.

### Out of scope for the demo

- Live connections to airlines, suppliers, parts marketplaces, couriers or maintenance systems
- Sending real emails or text messages
- Purchase orders, payments and invoicing
- Deciding whether a part is interchangeable, or whether an aircraft is airworthy
- Recording a maintenance release or acting as a technical logbook
- Native mobile apps (the web screens will still be usable on a tablet)

## 3. Users

| Role | What they do in the hub | Source |
|---|---|---|
| AOG coordinator | Opens the incident, sends quote requests, tracks progress, prepares updates | Assumed |
| Maintenance reviewer | Confirms the part number, reviews supplier documents, confirms work is finished | Assumed |
| Duty manager | Approves the supplier option, delivery ETA and customer updates | Assumed |
| Management viewer | Reads the summary and history; cannot edit | Assumed |

The aircraft's customer or operator receives updates but does not log in. A customer login is a possible later phase.

## 4. Demo story

An aircraft is grounded in Dallas and needs a hypothetical bleed air valve. Times count from the moment the incident is opened. A simulated clock drives them, and the screen always says so.

| Time | Event | What the audience sees |
|---|---|---|
| 0:00 | Incident opened from a technician's note | AI summarizes the note and lists missing details |
| 0:10 | Urgency set to Critical | The rule that produced the rating is shown |
| 0:25 | Part number confirmed by the maintenance reviewer | A part demand appears on the board |
| 0:35 | Quote requests sent to three suppliers | Reply deadlines start |
| 1:20 | Supplier A replies: fast and cheaper, but a document is missing | AI fills in the quote fields and flags the gap |
| 1:50 | Supplier B replies: slower and dearer, with complete documents | The comparison updates |
| 2:35 | Supplier C has not replied | The request turns overdue and escalates |
| 2:50 | Duty manager approves Supplier B | Part ETA is 18:50; AI drafts a customer update |
| 9:00 | Courier reports a three-hour delay | Part ETA moves to 21:50; a revised update is drafted |
| 21:50 | Part arrives | Maintenance reviewer checks it against the order |
| 25:30 | Maintenance reviewer records that the aircraft was released outside the hub | Incident is closed and enters the history |

The key moment is the supplier decision. The faster, cheaper supplier does not win, and the audience can see why.

## 5. Screens

A login page carrying the synthetic-data notice comes before these five screens.

### Screen 1: Incident board and intake

- Open incidents, sorted by urgency, with aircraft, location, time on ground, current step, owner and ETA
- Intake form: aircraft, location, fault description, time grounded, next affected flight, passengers affected, contact
- A box for pasting a technician note or email, from which AI suggests form values for the coordinator to accept or edit

### Screen 2: Parts and quote requests

- Parts board with columns: Needed, Confirmed, Quotes requested, Quotes received, Ordered, Received
- Part details: part number, description, quantity, acceptable condition, documents required
- Quote request builder: choose suppliers, review the message, set a reply deadline, send (simulated)

### Screen 3: Supplier comparison and approval

- Side-by-side table: availability, location, lead time, price, condition, documents, shipping risk
- Score with a breakdown for each rule
- Original supplier message beside the extracted values
- Approve or reject, with a required reason

### Screen 4: Incident timeline and updates

- Every event in order, showing who or what caused it
- Actions with an owner and due time; overdue actions are highlighted
- Draft customer update with source links, then edit, approve and send (simulated)

### Screen 5: Management summary and history

- Open incidents, average time on ground, overdue actions, incidents by current step
- Searchable closed incidents, each opening its full timeline
- All figures labelled as calculated from synthetic data

## 6. Functional requirements

**Must** items make up the demo. **Should** items follow if the Must items are finished and stable.

| ID | Requirement | Priority | Source |
|---|---|---|---|
| F1 | Create, edit and view an incident with aircraft, location, urgency and impact | Must | Brief |
| F2 | Suggest urgency from fixed rules; allow a person to choose another level; the record keeps what the rule suggested | Must | Assumed |
| F3 | Add required parts; only a maintenance reviewer can confirm a part number | Must | Assumed |
| F4 | Send a quote request to several suppliers, each with a reply deadline (simulated) | Must | Brief |
| F5 | Receive mock supplier emails and extract the quote into structured fields | Must | Brief |
| F6 | Compare and rank suppliers with visible rules | Must | Brief |
| F7 | Block approval when a required document is missing or the part number differs | Must | Assumed |
| F8 | Record approval or rejection with name, time and reason | Must | Brief |
| F9 | Track part ETA and estimated return to service separately, keeping every change | Must | Brief |
| F10 | Assign actions with an owner and due time; flag and escalate overdue ones | Must | Brief |
| F11 | Draft, approve and send customer updates (simulated) | Must | Brief |
| F12 | Close an incident only after the closing checks in section 7 pass | Must | Assumed |
| F13 | Show the management summary and incident history | Must | Brief |
| F14 | Record every change in an audit log that the app cannot edit | Must | Brief |
| F15 | Play, pause, step and reset the simulated timeline | Must | Assumed |
| F16 | Restrict actions by role, enforced on the server. Show each user what their role can do and who does the rest | Must | Assumed |
| F17 | Upload and view sample supplier documents | Should | Assumed |
| F18 | Export a closed incident report as PDF | Should | Assumed |
| F19 | Let a manager change the ranking weights and see the effect | Should | Assumed |

## 7. Business rules

All values below are proposed starting points. Someone with AOG experience should confirm them.

### Incident steps

Opened → Triaged → Sourcing → Option approved → In transit → Part received → Closed

An incident can be cancelled from any step before Closed, with a reason. If an approved option falls through, the incident returns to Sourcing.

### Urgency

| Level | Rule |
|---|---|
| Critical | The next affected flight is within 6 hours, or 100 or more passengers are affected |
| High | The next affected flight is within 24 hours |
| Standard | Everything else |

### Supplier ranking

Each option scores 0 to 100. The score is calculated by ordinary code; AI only explains the result in words.

| Factor | Weight | Calculation |
|---|---|---|
| Time to aircraft | 40% | Fastest time ÷ this option's time |
| Documents | 30% | Required documents supplied ÷ documents required |
| Shipping risk | 15% | Low = 100, Medium = 60, High = 20 |
| Price | 15% | Lowest price ÷ this option's price |

Worked example for the demo:

| | Supplier A | Supplier B |
|---|---|---|
| Location | Miami | Phoenix |
| Time to aircraft | 9 hours (100) | 16 hours (56.3) |
| Documents | 2 of 3 (66.7) | 3 of 3 (100) |
| Shipping risk | High: tight connection (20) | Low: direct (100) |
| Price | $18,400 (100) | $21,900 (84.0) |
| **Score** | **78.0** | **80.1** |
| Can be approved? | No, until the missing document arrives | Yes |

The three sample documents are an authorized release certificate (such as FAA Form 8130-3), a trace statement and a supplier certificate of conformance.

### Approval checks

An option cannot be approved if:

- a required document is missing,
- the quoted part number is not an exact match for the confirmed one,
- the quote has expired, or
- the maintenance reviewer has not reviewed its documents.

The demo has no override. An alternate part number is marked "Needs engineering review" and the hub never suggests that it is acceptable.

### Closing checks

- The part is recorded as received.
- The maintenance reviewer has recorded that release was completed outside the hub, with a reference.
- No open actions remain.
- The final customer update has been approved.

## 8. AI features

| Feature | How it works | Human step |
|---|---|---|
| Summarize emails and technician notes | AI model writes a short summary with a link to the source of each statement | Coordinator accepts or edits |
| Extract quote details | AI model fills in price, lead time, condition and documents, leaving unknown values blank | Coordinator confirms each quote |
| Find missing information | Code compares confirmed fields with a required list; AI words the follow-up question | Coordinator sends it |
| Rank suppliers | Code applies the rules in section 7; AI explains the outcome | Duty manager decides |
| Spot overdue milestones | Code compares due times with the simulated clock | Owner acts |
| Draft customer updates | AI model writes from confirmed incident facts and links to them | Duty manager approves |

Safeguards:

- AI output is labelled as a draft and is stored separately from confirmed data.
- AI cannot approve, send, close or change an incident.
- The server checks that each cited source exists in the incident. Uncited statements are marked "No source".
- Supplier messages are treated as data. Instructions inside them are ignored, and AI has no access to actions.
- If the AI service is unavailable, the app uses saved sample output, labelled "Saved sample".

## 9. Technical approach

```text
React + TypeScript web app
          |
Node.js API       ----  Timeline simulator (mock suppliers and courier)
   |          |
SQL database  AI service layer  ----  AI model, or saved sample output
(records, documents, audit log)
```

| Part | Choice | Reason |
|---|---|---|
| Web app | React with TypeScript | The brief allows React or Angular |
| API | Node.js with Express | Chosen for this project. The brief suggests .NET, so confirm the client accepts the change |
| Database | None needed for the demo: data is kept in memory. PostgreSQL is optional | Setting a connection string keeps the data on Supabase or any PostgreSQL server |
| Documents | Stored in the database, 5 MB limit | Everything moves together. Larger files would need file storage |
| AI | One server-side interface, provider configurable | Keeps the key off the browser and allows saved samples |
| Document search (RAG) | Not used in this demo | One incident has few messages, so they can go to the model directly. Add it when there are manuals or a large history to search |

Main records: Incident, Aircraft, PartDemand, Supplier, QuoteRequest, Quote, Document, Message, ActionItem, EtaChange, StakeholderUpdate, Approval, AiOutput, AuditEvent, User.

### Quality requirements

- Ordinary screens respond within one second on the demo machine.
- The full story can be run with no internet connection by using saved samples.
- Reset restores the starting data in under five seconds.
- Status is never shown by color alone, and the main flow works by keyboard.
- The synthetic-data notice appears on the login page, sample documents and exports, and in the footer of each screen.

### Sample data

- 1 main Dallas incident, 3 other open incidents and 8 closed incidents
- 3 suppliers, 6 or more mock emails and 6 sample documents
- Aircraft registrations in the form `N0xxx`. Real US registrations do not start with zero, so these cannot match a real aircraft
- Part numbers starting `SYN-`, and email addresses ending `.example`
- Company names checked against real aviation businesses before use

## 10. Build plan

| Phase | Work | Finished when |
|---|---|---|
| 0. Agree | Client answers the questions in section 12 | Scope and rules are signed off |
| 1. Foundation | Project setup, database, sample data, login, roles, audit log | Each role can log in, and reset works |
| 2. Core workflow | Screens 1 to 4 without AI; simulator | The Dallas story runs from opening to closure |
| 3. Decisions | Ranking, approval checks, ETA changes, escalation | The worked example gives 78.0 and 80.1, and Supplier A is blocked |
| 4. AI | Summaries, extraction, drafts, sources, saved samples | The story works both with the AI service and without it |
| 5. Summary and polish | Screen 5, visual design, accessibility, testing | All acceptance checks pass |
| 6. Demo package | Two-minute video, one-page architecture, status sheet, test accounts | Another person can run the demo from the instructions |

The AI step comes after the workflow so that a complete demo exists even if AI work takes longer than expected.

## 11. Acceptance checks

1. A presenter completes the Dallas story in five minutes or less without touching the database.
2. Edits are still there after the page is refreshed.
3. Approving Supplier A fails and names the missing document.
4. A coordinator cannot approve a supplier, including by calling the API directly.
5. The three-hour delay changes the ETA, keeps the old value and creates a new draft update.
6. Supplier C's request becomes overdue and creates an escalation.
7. Each source link in an AI summary opens the message it came from.
8. No update is sent without a recorded approval.
9. An incident with an open action cannot be closed.
10. The story completes with the network disconnected.

## 12. Questions for the client

| # | Question | Assumption until answered |
|---|---|---|
| 1 | Who will see this demo, and when? | AAS and possible GCC partners; no fixed date |
| 2 | Is the user an aircraft operator, an MRO coordinator or a support firm? | An operator's AOG desk |
| 3 | Are the ranking weights and urgency rules realistic? | Values in section 7 |
| 4 | Which documents must a supplier provide before approval? | The three listed in section 7 |
| 5 | May a part be ordered while a document is still pending? | No |
| 6 | Which AI provider may be used, and who pays for it? | Provider stays configurable; saved samples cover the gap |
| 7 | Should it run on a laptop or be hosted online? | Laptop first |
| 8 | Is there branding to follow? | Neutral design with no client logo |
| 9 | Who with AOG experience can review the workflow? | Not yet identified |

## 13. Risks

| Risk | Response |
|---|---|
| The workflow looks unrealistic to aviation professionals | Have an experienced person review section 7 before phase 3 |
| Viewers think AI is approving parts | Keep approval checks in code, show named approvers and label AI drafts |
| The demo is mistaken for a delivered client system | Show the synthetic-data notice and provide the status sheet |
| AI or internet fails during a presentation | Use saved samples and rehearse offline |
| Scope grows into a full maintenance system | Hold to five screens; log other ideas for a later phase |

## 14. Possible later phases

- Real email intake and sending
- Parts marketplace, courier and maintenance-system connections
- Customer portal and mobile alerts
- Supplier performance history
- Shared parts and supplier records with Project 03 (UK MRO Parts Traceability & Supplier RFQ)
