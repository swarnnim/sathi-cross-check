const { test } = require("node:test");
const assert = require("node:assert/strict");
const E = require("./engine.js");

const TODAY = "2026-12-11";
function runSample() {
  const ex = E.SAMPLE_PACK.sources.map(s => E.extractFacts(s.name, s.text));
  return { ex, res: E.crossCheck(ex, E.SAMPLE_PACK.profile, "nsp_post_matric", TODAY) };
}
const find = (res, pred) => res.findings.find(pred);

// --- Extraction with spans ---
test("extraction attaches an exact source span to every fact", () => {
  const { ex } = runSample();
  for (const e of ex) for (const f of e.facts) {
    assert.ok(f.span && f.span.length > 5, "fact without span: " + JSON.stringify(f));
    assert.equal(f.source, e.source);
  }
});

test("extracts all three submission deadlines with correct dates", () => {
  const { res } = runSample();
  const dates = res.facts.filter(f => f.field === "submission_deadline").map(f => f.value).sort();
  assert.deepEqual(dates, ["2027-10-20", "2027-10-31", "2027-11-15"]);
});

test("parses numeric and US-style dates", () => {
  const ex = E.extractFacts("X", "The last date to apply is 31/10/2026 for all students. Institute verification closes November 15, 2026 as per notice.");
  const dates = ex.facts.filter(f => f.value && /^\d{4}-/.test(f.value)).map(f => f.value).sort();
  assert.deepEqual(dates, ["2026-10-31", "2026-11-15"]);
});

// --- Seeded conflicts with correct safer actions ---
test("submission-deadline conflict detected; earliest date is operative", () => {
  const { res } = runSample();
  const c = find(res, f => f.type === "conflict" && f.field === "submission_deadline");
  assert.ok(c, "deadline conflict missing");
  assert.equal(res.operative.submission_deadline, "2027-10-20");
  assert.match(c.saferAction, /20 Oct 2027/);
  assert.ok(c.citations.length >= 3);
});

test("institute-verification conflict detected; earliest date operative", () => {
  const { res } = runSample();
  const c = find(res, f => f.type === "conflict" && f.field === "institute_verification");
  assert.ok(c);
  assert.equal(res.operative.institute_verification, "2027-11-15");
});

test("document gap: Bonafide Certificate required by one source only", () => {
  const { res } = runSample();
  const g = find(res, f => f.type === "gap" && /Bonafide/.test(f.title));
  assert.ok(g, "bonafide gap missing");
  assert.match(g.saferAction, /strictest/);
});

test("document gap: Fee Receipt required by one source only", () => {
  const { res } = runSample();
  assert.ok(find(res, f => f.type === "gap" && /Fee Receipt/.test(f.title)));
});

test("file-size conflict detected; strictest (smallest) limit operative", () => {
  const { res } = runSample();
  const c = find(res, f => f.type === "conflict" && f.field === "file_max_kb");
  assert.ok(c);
  assert.equal(res.operative.file_max_kb, 100); // documents: 100 < 200; photo rule tracked separately
  assert.equal(res.operative.photo_max_kb, 50);
});

test("file-format conflict detected; intersection satisfies all sources", () => {
  const { res } = runSample();
  const c = find(res, f => f.type === "conflict" && f.field === "file_formats");
  assert.ok(c);
  assert.deepEqual(res.operative.file_formats, ["PDF"]);
});

test("income-certificate rule conflict detected (issued-after vs validity years)", () => {
  const { res } = runSample();
  assert.ok(find(res, f => f.type === "conflict" && f.field === "income_certificate_rule"));
});

// --- Profile risks ---
test("name-spelling mismatch risk detected", () => {
  const { res } = runSample();
  const r = find(res, f => f.type === "risk" && f.field === "name_match");
  assert.ok(r);
  assert.equal(r.severity, "defective");
  assert.match(r.detail, /Swarnim Agnihotri/);
});

test("unseeded bank account is a blocker", () => {
  const { res } = runSample();
  const r = find(res, f => f.type === "risk" && f.field === "bank_seeding");
  assert.ok(r);
  assert.equal(r.severity, "blocks");
});

test("certificate predating issue window is a blocker", () => {
  const { res } = runSample();
  const r = find(res, f => f.type === "risk" && f.field === "income_cert_validity" && /predates/.test(f.title));
  assert.ok(r);
  assert.equal(r.severity, "blocks");
});

test("certificate expiring before verification closes is flagged", () => {
  const { res } = runSample();
  assert.ok(find(res, f => f.type === "risk" && f.field === "income_cert_validity" && /expires before/.test(f.title)));
});

test("documents not in hand are flagged with citations", () => {
  const { res } = runSample();
  const r = find(res, f => f.type === "risk" && f.field === "documents_in_hand");
  assert.ok(r);
  assert.match(r.title, /Caste Certificate/);
  assert.ok(r.citations.length > 0);
});

test("clean profile produces no name/bank/certificate risks", () => {
  const ex = E.SAMPLE_PACK.sources.map(s => E.extractFacts(s.name, s.text));
  const clean = { documentsInHand: ["Aadhaar Card","Income Certificate","Caste Certificate","Marksheet","Bank Passbook","Bonafide Certificate","Fee Receipt","Photograph"],
    nameAadhaar: "Asha Verma", nameMarksheet: "Asha Verma", nameBank: "Asha Verma",
    incomeCertIssueDate: "2027-05-01", bankSeeded: "yes" };
  const res = E.crossCheck(ex, clean, "nsp_post_matric", "2026-09-01");
  assert.equal(res.findings.filter(f => ["name_match","bank_seeding","income_cert_validity","documents_in_hand"].includes(f.field)).length, 0);
});

// --- Approval gate ---
test("approval gate: only approved proposals enter the checklist", () => {
  const { res } = runSample();
  const none = E.buildChecklist([], res.operative, TODAY);
  assert.equal(none.filter(i => i.kind === "approved_action").length, 0);
  const first = res.proposals[0];
  first.status = "approved";
  const approved = res.proposals.filter(p => p.status === "approved" || p.status === "edited");
  const items = E.buildChecklist(approved, res.operative, TODAY);
  const acts = items.filter(i => i.kind === "approved_action");
  assert.equal(acts.length, 1);
  assert.equal(acts[0].text, first.action);
  for (const p of res.proposals.slice(1)) assert.ok(!acts.some(a => a.text === p.action && p.status === "pending"));
});

test("checklist is dated against the earliest operative deadline and sorted", () => {
  const { res } = runSample();
  const items = E.buildChecklist(res.proposals.map(p => ({...p, status:"approved"})), res.operative, TODAY);
  const dues = items.map(i => i.due).filter(Boolean);
  assert.deepEqual(dues, [...dues].sort());
  const submit = items.find(i => /Submit personally/.test(i.text));
  assert.equal(submit.due, "2027-10-18"); // operative 20 Oct minus 2-day buffer
  const verif = items.find(i => /institute \(L1\) verification/i.test(i.text));
  assert.equal(verif.due, "2027-11-15");
});

// --- Failure paths ---
test("empty/unreadable source is marked unverified and contributes no facts", () => {
  const ex = E.extractFacts("Blank scan", "   ");
  assert.equal(ex.status, "unverified");
  assert.equal(ex.facts.length, 0);
  const res = E.crossCheck([ex], {}, "nsp_post_matric", TODAY);
  assert.ok(find(res, f => f.type === "unverified_source"));
});

test("missing fact is flagged explicitly, never invented", () => {
  const ex = [E.extractFacts("Partial", "Required documents to upload: Aadhaar Card and Income Certificate. Files must be PDF, maximum 100 KB.")];
  const res = E.crossCheck(ex, {}, "nsp_post_matric", TODAY);
  const m = find(res, f => f.type === "missing_fact" && f.field === "submission_deadline");
  assert.ok(m, "missing-deadline flag absent");
  assert.match(m.title, /Not found in your sources/);
  assert.equal(res.operative.submission_deadline, undefined);
});

test("agreeing sources are reported as agreement and risks still run", () => {
  const a = E.extractFacts("A", "The last date for student submission is 31 October 2026. Required documents to upload: Aadhaar Card, Income Certificate, Caste Certificate, Marksheet, Bank Passbook. Upload PDF files, maximum 200 KB.");
  const b = E.extractFacts("B", "Apply by 31 October 2026. Documents required: Aadhaar Card, Income Certificate, Caste Certificate, Marksheet, Bank Passbook. PDF only, maximum 200 KB file size.");
  const res = E.crossCheck([a, b], { bankSeeded: "no" }, "nsp_post_matric", "2026-09-01");
  assert.ok(find(res, f => f.type === "agree" && f.field === "submission_deadline"));
  assert.equal(res.findings.filter(f => f.type === "conflict").length, 0);
  assert.ok(find(res, f => f.type === "risk" && f.field === "bank_seeding"), "profile risks must still run when sources agree");
});

test("past operative deadline is flagged red as a blocker", () => {
  const ex = E.SAMPLE_PACK.sources.map(s => E.extractFacts(s.name, s.text));
  const res = E.crossCheck(ex, E.SAMPLE_PACK.profile, "nsp_post_matric", "2027-12-01"); // after operative 2027-10-20
  const r = find(res, f => f.type === "risk" && f.field === "submission_deadline" && /passed/.test(f.title));
  assert.ok(r);
  assert.equal(r.severity, "blocks");
});

test("no eligibility prediction is ever produced", () => {
  const { res } = runSample();
  const blob = JSON.stringify(res.findings.map(f => f.title + f.saferAction));
  assert.ok(!/you are eligible|you are not eligible|eligibility score/i.test(blob));
});
