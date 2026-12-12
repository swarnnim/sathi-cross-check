# Sathi Cross-Check

A cross-check agent with a human approval gate for scholarship applications.
Built for **CodeEncoders India 2026** (Agentic AI track), Round 2 — Functional
Product Development, inside the official window (10–13 Dec 2026).

**The problem.** First-generation students lose scholarships not on merit but on
paperwork: the NSP scheme card, the state portal and the institute notice
disagree on deadlines, document lists and file rules. Following the wrong
source means a Defective or Rejected application, or a form that lapses
unverified. Sathi Cross-Check reconciles the sources *before* submission.

**What it does**

1. Pick a scheme template (NSP Post-Matric, Central Sector, Generic State
   Portal) and answer 5 profile questions (fresh/renewal, category, state,
   course level, documents in hand), plus risk-check details (name spelling on
   Aadhaar / marksheet / bank, income-certificate issue date, Aadhaar-seeding).
2. Paste 2–3 sources about the scheme. A deterministic extractor pulls dates,
   required documents, file format/size rules, certificate-validity rules and
   eligibility lines — **every fact carries its exact source span**. A fact
   without a span is never produced.
3. The conflict & risk engine flags: same-field conflicts (two different last
   dates), document gaps (required by one source, absent in another),
   missing facts ("not found in your sources"), and profile risks
   (name-spelling mismatch, certificate expiring before verification closes,
   bank not Aadhaar-seeded) — each with severity: *blocks submission* /
   *risks Defective* / *informational*.
4. Every finding gets a **safer-action proposal** under a written policy:
   earliest operative date wins, strictest document rule wins, fix
   identity/validity risks before submission.
5. **Human approval gate:** approve / edit / reject each proposal. Only
   approved actions enter the plan. Nothing is submitted by the agent — ever.
6. Output: a dated action checklist (collect → scan to spec → verify
   name-match → submit personally → institute-verification follow-up) and a
   printable evidence sheet (every fact → its source line).

**Failure paths, by design:** an empty/unreadable source is marked
"unverified" and contributes nothing; a missing fact is flagged explicitly,
never invented; when sources agree, the app says so and still runs the
profile-risk checks; a past operative deadline is flagged as a blocker.

## Run it

No build step, no dependencies, no API keys, works offline:

- Open `index.html` directly in a browser, or
- serve the folder: `python3 -m http.server` then open `http://localhost:8000`
- On GitHub Pages it works as-is (static files only).

## Demo walkthrough (60 seconds)

1. Click **"Load sample pack (conflicting sources)"** — three sample sources
   that disagree on submission dates (20 Oct vs 31 Oct vs 15 Nov 2027),
   institute-verification dates, document lists (Bonafide Certificate and Fee
   Receipt each required by one source only), file rules (200 KB vs 100 KB;
   PDF/JPEG vs PDF-only), and income-certificate validity — plus a profile
   with a name mismatch, an old certificate and an unseeded bank account.
2. Click **"Run cross-check"** — 13 findings, blockers first, each with quoted
   source lines and a safer-action proposal.
3. Approve/edit/reject proposals at the gate, then **"Build my dated
   checklist"** — only approved actions appear, dated against the earliest
   operative deadline, with a full evidence sheet below.

## Architecture

| File | Role |
|---|---|
| `engine.js` | Deterministic extraction + conflict/risk engine + safer-action policy + checklist builder. Pure functions, no network, no LLM. Runs identically in browser and Node. |
| `index.html` | The 4-step UI (template/profile → sources → approval gate → checklist + evidence sheet). |
| `style.css` | Mobile-first styling + print stylesheet for the evidence sheet. |
| `engine.test.js` | `node:test` suite (23 tests, zero dependencies). |

Extraction is pattern-based (date formats incl. numeric and US-style,
document-name dictionary, size/format rules, validity rules) and constrained:
facts are only emitted with a source span, so the "no invented facts" rule is
enforced by construction, not by trust. Eligibility lines are carried
verbatim for the student to read — the app never predicts eligibility.

## Tests

```
node --test engine.test.js
```

**23/23 passing** (11 Dec 2026). Coverage: span attachment on every fact,
all seeded conflicts detected with the correct safer action (deadline,
verification, document gaps ×2, file size, file format, certificate rule),
profile risks (name mismatch, unseeded bank, certificate predating the issue
window, certificate expiring before verification, documents not in hand),
approval-gate exclusion (unapproved proposals never reach the checklist),
dated/sorted checklist, empty-source and missing-fact failure paths,
source-agreement path, past-deadline blocker, and a guard test that no
eligibility prediction is ever produced. On the seeded pack, detection is
100% (5/5 conflicts, 3/3 gaps, 5/5 profile risks) — measured by the suite,
not asserted.

## Honest limitations

- Source ingestion is paste-text in Round 2. PDF parsing and OCR of notice
  photos (planned in Round 1) are Round 3 candidates; the extractor interface
  (`extractFacts(sourceName, text)`) is unchanged by adding them.
- Extraction is deterministic pattern matching: phrasing far outside the
  covered patterns can be missed, in which case the field is flagged "not
  found in your sources" rather than guessed.
- Three scheme templates ship in Round 2, as scoped in Round 1.
- The sample pack is synthetic and labelled as such; it demonstrates the
  workflow, it is not official scheme data.

## AI-assistance disclosure

Round 1 promised: *"the Round 2 build starts from an empty repository inside
the official window."* It did. This build was written on 11 Dec 2026, inside
the Round 2 window (10–13 Dec 2026), with AI coding assistance (Muse)
used for drafting, implementation and test authoring, directed and reviewed
by the participant. No pre-built finished product was carried in from before
the window. The product itself makes no LLM calls.

## Participant

Swarnnim Agnihotri — Pandit Deendayal Energy University, Diploma in Computer
Engineering. Solo entry. Role: AI/ML (agent logic, extraction, conflict
engine), with full-stack implementation by the same participant.
