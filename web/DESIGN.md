---
name: AOG Recovery
description: A floodlit aircraft on a night-green stand, and the work that frees it
colors:
  night: "#07231a"
  green: "#0f4a37"
  green-hover: "#15604a"
  gold: "#f0b429"
  gold-tint: "#fcf0d0"
  paper: "#f4f8f2"
  sheet: "#ffffff"
  soft: "#e8f1ea"
  ink: "#0f211a"
  quiet: "#51645a"
  rule: "#dbe6de"
  control: "#83978b"
  red: "#b32318"
typography:
  display:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "clamp(36px, 5vw, 76px)"
    fontWeight: 640
    lineHeight: 1
    letterSpacing: "-.035em"
  headline:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 640
    lineHeight: 1.1
    letterSpacing: "-.025em"
  title:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 640
    lineHeight: 1.25
  body:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "13.5px"
    lineHeight: 1.55
rounded:
  control: "10px"
  sheet: "16px"
components:
  button-main:
    backgroundColor: "{colors.green}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.control}"
  button-gold:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.night}"
    rounded: "{rounded.control}"
---

# Design System: AOG Recovery

## Overview

**Creative North Star: "The floodlit stand"**

An aircraft that cannot fly waits on a wet stand at night. Green is the night and the team's finished work. Gold is the light: it falls on whatever needs a person now. The front page tells this as a scene. The app uses the same colours quietly, so that the work stays easy to scan.

## Colors

- **Night** (#07231a): the top bar, the band at the head of each page and the best supplier.
- **Green** (#0f4a37): main buttons, links, the open tab and finished steps.
- **Gold** (#f0b429): "your turn", time on the ground, the best score, and the main action on a dark surface.
- **Paper, sheet and soft**: the page, the white surfaces on it and quiet panels.
- **Red** (#b32318): critical, overdue, missing and errors only.

The visitor can pick a second theme, **Navy and brass**, from the palette button in the top bar. It sets the same variables to navy, brass and ivory (see `:root[data-theme=navy]` in `styles.css`) and has its own aircraft pictures and its own type: Instrument Serif for titles and large figures, Instrument Sans for the rest, and JetBrains Mono for part and reference numbers (see `navy-type.css`). Never write a colour straight into a rule: use a variable, so both themes follow.

**The Gold Rule.** Gold always means "look here now".

## Typography

One family, Mona Sans, slightly wide (112%) for headings and registrations. Working screens stay compact at 13.5px. The front page starts at 16px.

## Layout

The app has one top bar with the role menu on the right, a dark band with the page heading, then white sheets that overlap the band. The content is at most 1380px wide. Layouts change at 1000px, 860px and 700px.

An incident has the step bar on top, one step in the middle and the incident file beside it. The action bar stays at the bottom of the step: Back on the left, the main button on the right. On phones the step bar becomes a list that opens, the file becomes a sheet and the main button is full width.

Small text uses 11.5, 12, 12.5 and 13px. Step and panel headings use 14 to 21px.

## Elevation & Depth

Sheets have one soft shadow, `0 1px 2px #07231a0f, 0 10px 30px -12px #07231a2e`. Dark surfaces have none.

## Shapes

Controls have 10px corners and sheets 16px. The brand mark is two gold stripes, taken from the aircraft's tail.

## Components

- **Step bar:** nine steps, each with a number or icon and a word: Done, Now, Check again or Not started.
- **Main button:** one for each step. It names what it does, and becomes Next when nothing has changed. It always answers, and lists what is missing.
- **Notes:** gold tint for a change that needs attention, red for a problem, soft green for settled facts. Messages after an action appear in the top bar.
- **Timeline:** a solid gold line for time spent, dashes for time expected, and a small aircraft at the present moment.
- **Person tag:** initials, name and role. Yours is gold.
- **Aircraft pictures:** rendered from our own model. See `art/README.md`.

### Dashboard
Key figures sit in one white strip that overlaps the dark top. A solid green panel with the gold button to the Aircraft page follows directly below. All other figures come after it. Bars are green, 8px or thinner, with the number beside them. Gold marks only the slowest stage. Red is only for overdue and critical.

### Info mark
A 24px "i" to the right of each page and step title. It opens a white window of up to 320px with one or two short paragraphs. Texts live in `web/src/about.ts`.

## Do's and Don'ts

### Do:
- **Do** name the person who acts next on every screen.
- **Do** keep the synthetic-data note on the front page, the sign-in page and every working screen.
- **Do** check every screen at 360px wide.

### Don't:
- **Don't** use blue, grey page backgrounds or a colour for each role.
- **Don't** add a sidebar or role tabs.
- **Don't** use gold for decoration.
- **Don't** show real airlines, aircraft types, logos or customer claims.
