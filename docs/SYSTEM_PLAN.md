# Plan: from guided demo to working system

26 December 2026. Status: built. This is the plan as approved, so section 2 describes the app before the change.

## 1. The result

A user opens an aircraft and works through its recovery on one screen. Every step is listed at the top. The main button finishes the current step and opens the next one. Any earlier step can be opened and corrected, and a correction reaches everything that depends on it.

There is no simulated clock, no demo bar and no automatic tour. The colours, type and general look stay as they are.

## 2. What is in the way today

| Today | Why it feels like a demo | Change |
|---|---|---|
| A bar with a clock, Start demo, Jump to a stage and Start over | It is a presenter's tool | Removed |
| The user must run the clock before a supplier replies or a part arrives | Work stops for no reason | Replies come at once. People record delivery events |
| One step is spread over up to three places: the step panel, the Parts page and the Suppliers tab | The user has to look for the next action | One workspace with one main button |
| The 13 steps are a list to read | It cannot be used to move around | A step bar that can be clicked |
| After a step is done, much of it cannot be changed. A confirmed part number is locked | Real work contains mistakes | Every step can be corrected, under clear rules |
| Autofill buttons, "You are now Sam Okonkwo" messages | They explain a show, not a job | Removed |
| Changes disappear when the app stops or the browser tab closes | A system keeps its records | Data is saved |

## 3. The recovery in nine steps

Thirteen steps become nine. Nothing is lost: small steps that belong together share a screen.

| # | Step | On this screen | Main button | Role |
|---|---|---|---|---|
| 1 | Report | Technician's note, aircraft, fault, flight, contact, urgency | Open incident and continue | Coordinator |
| 2 | Part | Part number, description, quantity, condition, required documents | Confirm part and continue | Reviewer |
| 3 | Quotes | Choose suppliers and send. Replies appear below, already filled in | Send requests, then Accept quotes and continue | Coordinator |
| 4 | Documents | Each supplier's certificates, with missing ones marked | Mark as reviewed and continue | Reviewer |
| 5 | Decision | Ranked options side by side, and the reason for the choice | Approve [supplier] and continue | Manager |
| 6 | Customer update | The drafted message beside the facts it uses | Send update and continue | Manager |
| 7 | Delivery | Tracking number, arrival time, courier events, check on arrival | Accept part and continue | Coordinator, then reviewer |
| 8 | Release | Release reference and time | Record release and continue | Reviewer |
| 9 | Close | Final customer update and closing checks | Close incident | Manager, then coordinator |

The button names what it does, because "Next" alone would hide that it sends a message or approves spending. When a finished step is opened and nothing has changed, the button simply says **Next**.

## 4. The workspace

```text
+-------------------------------------------------------------------+
| N0472R  Dallas  Critical            3 h 20 min on the ground       |
| (✓)Report (✓)Part (●)Quotes (4)Documents (5)Decision ... (9)Close  |
+------------------------------------------+------------------------+
|                                          | Incident file          |
|  The current step: one form, one task    | Facts | Messages |     |
|                                          | Tasks | History        |
|                                          |                        |
+------------------------------------------+------------------------+
| Back             Saved 14:32                Accept and continue →  |
+-------------------------------------------------------------------+
```

- **Step bar.** Always visible. Each step is done, current, not started or needs attention. An icon and words show this, not colour alone. Finished steps open for editing. Later steps open as a preview that says what they need first.
- **Step area.** Only what this step needs. No page changes between steps.
- **Incident file.** Facts, messages, tasks and history stay beside the work, so nobody leaves the step to check something. The PDF report is here too.
- **Action bar.** Back on the left, the main button on the right, in the same place on every step.
- **Unfinished input is kept.** Going back, reloading or opening another aircraft does not lose what was typed.
- **Errors.** The main button always responds. If something is missing, it lists the problems and moves to the first one.
- **Phones.** The step bar becomes "Step 3 of 9, Quotes" and opens the full list. The incident file opens as a sheet. The main button stays at the bottom.
- **Own address for each step**, so the browser's Back button, bookmarks and shared links work.

### The other screens

- **Aircraft** stays the home page. Selecting an aircraft opens it at its current step. A **My work** filter shows what is waiting for the signed-in user.
- **Reports received** is new on the home page: technicians' notes waiting to be opened. One click starts step 1 with the note already in it. This replaces the sample-note and Autofill buttons with something a real desk has.
- **Parts** stays as the overview across aircraft. A card opens the right step instead of a separate panel.
- **Summary** stays. **How it works** becomes **Help**.
- **Front page.** The design stays. "Start the guided demo" becomes "Sign in", and the text about the demo running by itself goes.

## 5. Correcting a mistake

Each fact is stored once, so a correction shows everywhere at the same moment. The harder part is work that was based on the old value. These rules decide what happens to it.

| Corrected | Updated automatically | Must be checked again |
|---|---|---|
| Aircraft, station or contact | All screens, the report and any unsent update | If a customer update was already sent, a correction is drafted |
| Flight time or passengers | The suggested urgency | The urgency, if the suggestion now differs |
| Part number, quantity or condition | Old quotes are marked out of date and new ones requested | Part, Quotes, Documents and Decision |
| A value in a quote | Scores and ranking. Arrival time, if that quote was approved | The decision, if that quote was approved |
| A supplier document | The missing-document check | Documents, and the decision if already approved |
| Scoring weights | The ranking of open choices | Nothing. Past approvals keep the score they were based on |
| Arrival time | Expected return to service, and a new customer update | Customer update |
| Release reference | The report | Nothing. The old value stays in the history |

How it works for the user:

1. **Before saving**, a short message says what will follow. For example: "This cancels the approval of Copperline and asks the suppliers again."
2. **After saving**, affected steps show **Needs attention**, with the reason. The main button leads through only those steps.
3. **History** records the old value, the new value, who changed it, when and why. Nothing is erased.
4. **A placed order is not cancelled silently.** The duty manager has to confirm it.
5. **A closed incident is read-only.** The duty manager can reopen it with a reason.
6. **Two people editing at once:** the second is told that the record has changed and sees the new values. No work is overwritten.

Problems found late use the same path. A delivered part gets a second choice, **Report a problem**: wrong part, damaged, or documents missing. The problem then shows on the step bar, the aircraft list and the task list, and the incident returns to the step that can solve it.

## 6. Time, suppliers and delivery

- **Time.** The app uses the real date and time. Nobody needs to manage it. Time on the ground stays, because it is the main measure in an AOG case. It counts from the time grounded that the user enters.
- **Quotes.** Sending the requests adds every chosen supplier's reply in the same action, with price, delivery time, risk and documents filled in. Each value can be checked against the message and corrected. Missing documents arrive as soon as they are requested.
- **A different leader in the Dallas case.** Halden, which never answered in the demo, now replies. With the current rules it scores 80.6, ahead of Copperline at 80.1 and Tamarind at 78.0. Tamarind is still blocked by its missing document.
- **Delivery.** People record Dispatched, Delayed and Arrived, with the new arrival time. A delay updates the expected return to service and drafts a customer update.
- **Overdue tasks** are worked out from real due times.
- **Supplier connection.** Replies are generated behind one small interface. A real email or supplier connection can replace it later without changing the screens.

## 7. Roles

In a real company one account can hold several roles. We add this.

- **AOG desk lead** (new account): holds the coordinator, reviewer and manager roles, so one person can go through all nine steps with the main button and never change user.
- **Single-role accounts** stay. After their step they see who has it next, and a button to their own next task.
- The server still checks every action. History records the person and the role they acted in.
- The user menu keeps **Switch user**. The app never switches by itself.

One limit to know: when one account holds every role, one person can both check and approve a part. Many companies forbid this. A setting, **Require a different person to approve**, will be available and off at first.

## 8. Saving data

| Where it runs | Today | After |
|---|---|---|
| Your computer (`npm start`) | Lost when the app stops | Saved in a local folder |
| Netlify | Lost when the tab closes | Saved in that visitor's browser. Each visitor has their own copy |
| With Supabase | Saved | Saved, and shared by all users |

Netlify can only serve files. For several people to work on the same incidents, the app needs Supabase and a host that runs the server, such as a small VPS.

Sample incidents get dates relative to the first start, so they look current. **Restore sample data** moves to the desk lead's user menu and asks for confirmation.

## 9. What stays from the client's brief

- The note that all data is synthetic, on the front page, the sign-in page and in the footer. The brief requires it. The word "demo" goes; this note does not.
- Qualified people confirm parts, documents and release. The app records it and never certifies.
- AI drafts and reads. It never approves, sends or closes.
- Supplier emails are not really sent. The Quotes step says so in one short line.

The PRD needs three changes: F15 (the simulated timeline) is removed, F4 and F5 now describe immediate replies, and corrections become a new requirement.

## 10. Build order

Each stage ends with a working app and passing tests.

1. **Real time and data.** Remove the simulated clock and scheduled events. Add immediate replies, delivery events and saved data.
2. **Corrections.** Add the rules in section 5 on the server, reopening, problem reports, the edit-conflict check and accounts with several roles.
3. **Workspace.** Step bar, nine steps, incident file and action bar, on desktop and phone.
4. **Remove the demo.** The bar, the tour, the pointer, automatic user changes, Autofill, and all demo wording on the site.
5. **Surrounding screens.** Aircraft, Reports received, Parts, Summary, Help and the front page buttons.
6. **Checks and documents.** Then update the README, PRD, overview and design notes. Replace the demo script with a short user guide.

## 11. How we know it is finished

- One person can take a new report to a closed incident using only the form fields and the main button.
- No step needs another page, a wait or a clock.
- Every row in section 5 has an automatic test: change the value, then check each place that depends on it.
- A reload or a restart loses nothing.
- Each role can still do only its own work, and the server refuses the rest.
- All nine steps work at 360px wide and with the keyboard alone.
- The words "demo", "simulated clock" and "Autofill" no longer appear in the app.
