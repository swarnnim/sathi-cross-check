/*
 * Sathi Cross-Check — deterministic cross-check engine.
 * No LLM calls, no network, no API keys. Every extracted fact carries the
 * exact source span it came from; a fact without a span is never produced.
 * Runs in the browser (window.SathiEngine) and in Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.SathiEngine = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const MONTHS = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
    september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
  };

  const TEMPLATES = {
    nsp_post_matric: {
      id: "nsp_post_matric", name: "NSP Post-Matric Scholarship",
      expectedFields: ["submission_deadline", "institute_verification", "documents", "file_rules"],
      coreDocuments: ["Aadhaar Card", "Income Certificate", "Caste Certificate", "Marksheet", "Bank Passbook"]
    },
    central_sector: {
      id: "central_sector", name: "Central Sector Scheme (CSSS)",
      expectedFields: ["submission_deadline", "institute_verification", "documents", "file_rules"],
      coreDocuments: ["Aadhaar Card", "Income Certificate", "Marksheet", "Bank Passbook"]
    },
    generic_state: {
      id: "generic_state", name: "Generic State Portal Scholarship",
      expectedFields: ["submission_deadline", "documents", "file_rules"],
      coreDocuments: ["Aadhaar Card", "Income Certificate", "Marksheet", "Domicile Certificate"]
    }
  };

  const DOCUMENT_PATTERNS = [
    ["Aadhaar Card", /aadhaar(\s+card)?/i],
    ["Income Certificate", /income\s+certificate/i],
    ["Caste Certificate", /(caste|category)\s+certificate/i],
    ["Marksheet", /mark\s?sheet|mark\s?list/i],
    ["Bank Passbook", /bank\s+(passbook|account|details)/i],
    ["Bonafide Certificate", /bonafide\s+certificate/i],
    ["Fee Receipt", /fee\s+receipt/i],
    ["Domicile Certificate", /domicile\s+certificate/i],
    ["Photograph", /photograph|passport[\s-]?size\s+photo/i],
    ["Migration Certificate", /migration\s+certificate/i],
    ["Ration Card", /ration\s+card/i],
    ["Disability Certificate", /disability\s+certificate/i]
  ];

  function toISODate(y, m, d) {
    const dt = new Date(Date.UTC(y, m, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
    return dt.toISOString().slice(0, 10);
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    const names = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return d + " " + names[m - 1] + " " + y;
  }

  function sentencesOf(text) {
    return String(text || "")
      .replace(/\r/g, "")
      .split(/\n+/)
      .flatMap(line => line.split(/(?<=[.!?])\s+(?=[A-Z0-9])/))
      .map(s => s.trim())
      .filter(Boolean);
  }

  function classifyDate(sentence) {
    const s = sentence.toLowerCase();
    if (/defect|correction window/.test(s)) return "defect_deadline";
    if (/institute.*verif|verif.*institute|\bl1\b|nodal/.test(s)) return "institute_verification";
    if (/district|state.*verif|verif.*state|\bl2\b|ministry/.test(s)) return "state_verification";
    if (/issued after|valid|expir/.test(s)) return "certificate_rule_date";
    if (/last date|deadline|apply by|submit by|submission|closes|closing|apply before|\bsubmit\b|\bapply\b|help desk/.test(s)) return "submission_deadline";
    return "other_date";
  }

  function findDates(sentence) {
    const out = [];
    let m;
    const reLong = /(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{4})/gi;
    while ((m = reLong.exec(sentence))) out.push(toISODate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
    const reUS = /(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/gi;
    while ((m = reUS.exec(sentence))) out.push(toISODate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]));
    const reNum = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/g;
    while ((m = reNum.exec(sentence))) out.push(toISODate(+m[3], +m[2] - 1, +m[1]));
    return out.filter(Boolean);
  }

  function extractFacts(sourceName, text) {
    const facts = [];
    const clean = String(text || "").trim();
    if (clean.length < 20) {
      return { source: sourceName, status: "unverified", reason: "Source is empty or too short to read — marked unverified, never guessed.", facts: [] };
    }
    const sentences = sentencesOf(clean);
    for (const sent of sentences) {
      // Dates
      for (const iso of findDates(sent)) {
        const field = classifyDate(sent);
        facts.push({ field, value: iso, display: fmtDate(iso), source: sourceName, span: sent });
      }
      // Documents required
      for (const [doc, re] of DOCUMENT_PATTERNS) {
        if (re.test(sent) && /(required|upload|submit|attach|document|must|need|provide|enclose|mandatory|list)/i.test(sent)) {
          facts.push({ field: "document", value: doc, display: doc, source: sourceName, span: sent });
        }
      }
      // File size rule
      const sizeM = sent.match(/(?:maximum|max|up to|not exceed|under|below|within)?\s*(\d+(?:\.\d+)?)\s*(kb|mb)\b/i);
      if (sizeM && /(file|size|upload|scan|photo|document|kb|mb)/i.test(sent)) {
        const kb = sizeM[2].toLowerCase() === "mb" ? Math.round(parseFloat(sizeM[1]) * 1024) : Math.round(parseFloat(sizeM[1]));
        facts.push({ field: "file_max_kb", value: kb, display: kb + " KB", source: sourceName, span: sent });
      }
      // File formats
      const fmts = [];
      if (/\bpdf\b/i.test(sent)) fmts.push("PDF");
      if (/\bjpe?g\b/i.test(sent)) fmts.push("JPEG");
      if (/\bpng\b/i.test(sent)) fmts.push("PNG");
      if (fmts.length && /(format|file|upload|scan|only|accepted)/i.test(sent)) {
        facts.push({ field: "file_formats", value: fmts.slice().sort().join("+"), display: fmts.join(" / "), source: sourceName, span: sent });
      }
      // Income certificate validity rule (years)
      const valM = sent.match(/income\s+certificate[^.]*?valid\s+for\s+(one|two|three|four|five|\d+)\s+years?/i);
      if (valM) {
        const words = { one: 1, two: 2, three: 3, four: 4, five: 5 };
        const years = words[valM[1].toLowerCase()] || parseInt(valM[1], 10);
        facts.push({ field: "income_cert_validity_years", value: years, display: years + " year(s) from issue", source: sourceName, span: sent });
      }
      // Eligibility lines (kept verbatim, never interpreted into a prediction)
      if (/eligible|eligibility|family income|annual income|minimum.*marks|% marks/i.test(sent)) {
        facts.push({ field: "eligibility_line", value: sent, display: sent, source: sourceName, span: sent });
      }
    }
    // De-duplicate identical facts from the same source
    const seen = new Set();
    const deduped = facts.filter(f => {
      const k = f.field + "|" + f.value + "|" + f.span;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    return { source: sourceName, status: deduped.length ? "read" : "unverified", reason: deduped.length ? "" : "No recognisable facts found — marked unverified, never guessed.", facts: deduped };
  }

  function normName(n) {
    return String(n || "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  }

  function addDays(iso, days) {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  }

  function crossCheck(extractions, profile, templateId, todayISO) {
    const template = TEMPLATES[templateId] || TEMPLATES.generic_state;
    const findings = [];
    const allFacts = extractions.flatMap(e => e.facts);
    const byField = f => allFacts.filter(x => x.field === f);
    const cite = facts => facts.map(f => ({ source: f.source, span: f.span, display: f.display }));

    // Unverified sources
    for (const e of extractions) {
      if (e.status === "unverified") {
        findings.push({ type: "unverified_source", field: "source", severity: "informational",
          title: "Source could not be read: " + e.source,
          detail: e.reason + " No facts were taken from it.",
          citations: [], saferAction: "Re-paste a readable copy of “" + e.source + "” or check the official scheme card. Nothing was guessed from it." });
      }
    }

    // Date conflicts / agreements
    const dateFields = [
      ["submission_deadline", "Student submission deadline", "blocks"],
      ["institute_verification", "Institute (L1) verification deadline", "defective"],
      ["state_verification", "District/State (L2) verification deadline", "defective"],
      ["defect_deadline", "Defect-correction deadline", "defective"]
    ];
    const operative = {};
    for (const [field, label, sev] of dateFields) {
      const facts = byField(field);
      if (!facts.length) continue;
      const distinct = [...new Set(facts.map(f => f.value))].sort();
      operative[field] = distinct[0]; // earliest operative date wins
      if (distinct.length > 1) {
        findings.push({ type: "conflict", field, severity: sev,
          title: label + " conflict: " + distinct.map(fmtDate).join(" vs "),
          detail: "Your sources give " + distinct.length + " different dates for the same step. Following the later one risks a lapsed or unverified application.",
          citations: cite(facts),
          saferAction: "Treat " + fmtDate(distinct[0]) + " (the earliest date) as operative and finish this step before it." });
      } else if (facts.length > 1) {
        findings.push({ type: "agree", field, severity: "informational",
          title: label + " — sources agree: " + fmtDate(distinct[0]),
          detail: facts.length + " sources state the same date.",
          citations: cite(facts),
          saferAction: "Plan against " + fmtDate(distinct[0]) + "." });
      }
    }

    // Document gaps: required by some sources, absent in others
    const docFacts = byField("document");
    const sourcesWithDocs = [...new Set(docFacts.map(f => f.source))];
    const docsBySource = {};
    for (const f of docFacts) (docsBySource[f.source] = docsBySource[f.source] || new Set()).add(f.value);
    const allDocs = [...new Set(docFacts.map(f => f.value))];
    for (const doc of allDocs) {
      const requiring = sourcesWithDocs.filter(s => docsBySource[s].has(doc));
      const missingFrom = sourcesWithDocs.filter(s => !docsBySource[s].has(doc));
      if (missingFrom.length && requiring.length) {
        findings.push({ type: "gap", field: "document", severity: "defective",
          title: "Document gap: " + doc,
          detail: doc + " is required by " + requiring.join(", ") + " but is not mentioned by " + missingFrom.join(", ") + ". A missing upload is a common Defective reason.",
          citations: cite(docFacts.filter(f => f.value === doc)),
          saferAction: "Obtain and upload " + doc + " anyway — the strictest document rule wins." });
      }
    }
    // Core documents in template but in no source
    for (const doc of template.coreDocuments) {
      if (!allDocs.includes(doc)) {
        findings.push({ type: "missing_fact", field: "document", severity: "defective",
          title: "Not in your sources: " + doc,
          detail: "The " + template.name + " template normally expects " + doc + ", but none of your sources mention it. This is flagged, not assumed.",
          citations: [],
          saferAction: "Check the official scheme card for whether " + doc + " is required this cycle before you submit." });
      }
    }

    // File rules conflicts (photograph rules are tracked separately from document rules)
    const isPhoto = f => /photograph|photo/i.test(f.span);
    const sizeFacts = byField("file_max_kb");
    const docSizeFacts = sizeFacts.filter(f => !isPhoto(f));
    const photoSizeFacts = sizeFacts.filter(isPhoto);
    if (docSizeFacts.length) {
      const distinct = [...new Set(docSizeFacts.map(f => f.value))].sort((a, b) => a - b);
      operative.file_max_kb = distinct[0];
      if (distinct.length > 1) {
        findings.push({ type: "conflict", field: "file_max_kb", severity: "defective",
          title: "File-size rule conflict: " + distinct.map(v => v + " KB").join(" vs "),
          detail: "Sources set different maximum file sizes for documents. An oversized upload can be rejected at submission.",
          citations: cite(docSizeFacts),
          saferAction: "Compress every document upload to " + distinct[0] + " KB or less (strictest rule wins)." });
      }
    }
    if (photoSizeFacts.length) operative.photo_max_kb = Math.min(...photoSizeFacts.map(f => f.value));
    const fmtFacts = byField("file_formats");
    const docFmtFacts = fmtFacts.filter(f => !isPhoto(f));
    const photoFmtFacts = fmtFacts.filter(isPhoto);
    if (docFmtFacts.length) {
      const sets = docFmtFacts.map(f => f.value.split("+"));
      const intersection = sets.reduce((a, b) => a.filter(x => b.includes(x)));
      operative.file_formats = intersection.length ? intersection : sets[0];
      const distinctSets = [...new Set(docFmtFacts.map(f => f.value))];
      if (distinctSets.length > 1) {
        findings.push({ type: "conflict", field: "file_formats", severity: "defective",
          title: "File-format conflict: " + distinctSets.join(" vs "),
          detail: "Sources accept different document file formats.",
          citations: cite(docFmtFacts),
          saferAction: "Use " + (intersection.length ? intersection.join(" / ") : sets[0].join(" / ")) + " for every document upload — it satisfies all sources." +
            (photoFmtFacts.length ? " For the photograph, follow its own stated rule (" + photoFmtFacts[0].display + ")." : "") });
      }
    }

    // Income certificate rule conflict (issued-after date vs validity years)
    const issuedAfter = byField("certificate_rule_date");
    const validity = byField("income_cert_validity_years");
    if (issuedAfter.length && validity.length) {
      findings.push({ type: "conflict", field: "income_certificate_rule", severity: "defective",
        title: "Income certificate validity rule conflict",
        detail: "One source requires the certificate to be issued after " + fmtDate(issuedAfter[0].value) + "; another says it stays valid for " + validity[0].value + " year(s) from issue. Both cannot be the operative rule.",
        citations: cite([...issuedAfter, ...validity]),
        saferAction: "Follow the stricter reading: use a certificate issued after " + fmtDate(issuedAfter[0].value) + "." });
    }

    // Missing expected fields
    const fieldLabels = { submission_deadline: "student submission deadline", institute_verification: "institute verification deadline", documents: "required document list", file_rules: "file format/size rules" };
    for (const ef of template.expectedFields) {
      const present = ef === "documents" ? docFacts.length > 0
        : ef === "file_rules" ? (sizeFacts.length + fmtFacts.length) > 0
        : byField(ef).length > 0;
      if (!present) {
        findings.push({ type: "missing_fact", field: ef, severity: ef === "submission_deadline" ? "blocks" : "defective",
          title: "Not found in your sources: " + fieldLabels[ef],
          detail: "No source states the " + fieldLabels[ef] + ". Sathi Cross-Check will not invent it.",
          citations: [],
          saferAction: "Check the official scheme card for the " + fieldLabels[ef] + " and add that source, then re-run the cross-check." });
      }
    }

    // ---- Profile risks ----
    const p = profile || {};
    // Name mismatch across entered document names
    const names = [["Aadhaar", p.nameAadhaar], ["Marksheet", p.nameMarksheet], ["Bank account", p.nameBank]]
      .filter(([, v]) => normName(v));
    const distinctNames = [...new Set(names.map(([, v]) => normName(v)))];
    if (distinctNames.length > 1) {
      findings.push({ type: "risk", field: "name_match", severity: "defective",
        title: "Name-spelling mismatch across your documents",
        detail: names.map(([k, v]) => k + ": “" + v + "”").join(" · ") + ". Name mismatch across Aadhaar / marksheet / bank records is a documented Defective/Rejected cause.",
        citations: [],
        saferAction: "Fix the spelling so every document matches exactly (start with the bank/Aadhaar record) before you submit." });
    }
    // Bank not Aadhaar-seeded
    if (p.bankSeeded === "no") {
      findings.push({ type: "risk", field: "bank_seeding", severity: "blocks",
        title: "Bank account is not Aadhaar-seeded",
        detail: "Scholarship payment is routed to the Aadhaar-seeded bank account. An unseeded account can block payment even after approval.",
        citations: [],
        saferAction: "Visit your bank and get the account Aadhaar-seeded (NPCI mapping) before submission; keep the seeding confirmation." });
    } else if (p.bankSeeded === "unknown") {
      findings.push({ type: "risk", field: "bank_seeding", severity: "defective",
        title: "Aadhaar-seeding status unknown",
        detail: "You have not confirmed whether your bank account is Aadhaar-seeded for scholarship payment.",
        citations: [],
        saferAction: "Confirm Aadhaar-seeding with your bank before submission." });
    }
    // Certificate validity vs operative dates
    if (p.incomeCertIssueDate) {
      const issue = p.incomeCertIssueDate;
      if (issuedAfter.length && issue <= issuedAfter[0].value) {
        findings.push({ type: "risk", field: "income_cert_validity", severity: "blocks",
          title: "Income certificate predates the required issue window",
          detail: "Your certificate was issued " + fmtDate(issue) + ", but a source requires issue after " + fmtDate(issuedAfter[0].value) + ".",
          citations: cite(issuedAfter),
          saferAction: "Get a fresh income certificate issued after " + fmtDate(issuedAfter[0].value) + " before you submit." });
      }
      if (validity.length) {
        const expiry = addDays(issue, Math.round(validity[0].value * 365.25));
        const verifClose = operative.institute_verification || operative.submission_deadline;
        if (verifClose && expiry < verifClose) {
          findings.push({ type: "risk", field: "income_cert_validity", severity: "blocks",
            title: "Income certificate expires before verification closes",
            detail: "Issued " + fmtDate(issue) + " with " + validity[0].value + "-year validity, it expires around " + fmtDate(expiry) + " — before verification closes on " + fmtDate(verifClose) + ".",
            citations: cite(validity),
            saferAction: "Renew the income certificate now so it stays valid through verification." });
        }
      }
    }
    // Documents in hand vs required
    const inHand = new Set(p.documentsInHand || []);
    const missingInHand = allDocs.filter(d => !inHand.has(d));
    if (missingInHand.length) {
      findings.push({ type: "risk", field: "documents_in_hand", severity: "defective",
        title: "Required documents not yet in hand: " + missingInHand.join(", "),
        detail: "Your sources require these, but your profile says you do not have them yet.",
        citations: cite(docFacts.filter(f => missingInHand.includes(f.value))),
        saferAction: "Collect " + missingInHand.join(", ") + " first — start with the slowest (certificates) today." });
    }
    // Deadline already passed (earliest operative)
    if (todayISO && operative.submission_deadline && operative.submission_deadline < todayISO) {
      findings.push({ type: "risk", field: "submission_deadline", severity: "blocks",
        title: "Earliest stated submission deadline has passed",
        detail: "The earliest operative date in your sources (" + fmtDate(operative.submission_deadline) + ") is before today (" + fmtDate(todayISO) + "). One source may be stale — but the earliest date is treated as operative until the official card says otherwise.",
        citations: cite(byField("submission_deadline")),
        saferAction: "Check the official scheme card today for an extension; if none, ask your institute nodal officer about the defect/next window." });
    }

    const sevRank = { blocks: 0, defective: 1, informational: 2 };
    findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

    const proposals = findings
      .filter(f => f.type !== "agree")
      .map((f, i) => ({
        id: "P" + (i + 1), findingType: f.type, field: f.field, severity: f.severity,
        title: f.title, action: f.saferAction, citations: f.citations, status: "pending"
      }));

    return { findings, proposals, operative, facts: allFacts };
  }

  function buildChecklist(approvedProposals, operative, todayISO) {
    const items = [];
    const D = operative.submission_deadline || null;
    const V = operative.institute_verification || null;
    const push = (text, due, kind) => items.push({ text, due: due || null, dueLabel: due ? fmtDate(due) : "Set from official scheme card", kind });
    // Approved proposals become dated tasks
    for (const pr of approvedProposals) {
      let due = D ? addDays(D, -7) : null;
      if (pr.field === "name_match" || pr.field === "income_cert_validity" || pr.field === "bank_seeding") due = D ? addDays(D, -14) : null;
      if (pr.field === "document" || pr.field === "documents_in_hand") due = D ? addDays(D, -10) : null;
      if (pr.field === "submission_deadline") due = D;
      if (pr.field === "institute_verification") due = V;
      push(pr.action, due, "approved_action");
    }
    // Standard submission-ready steps
    const fmtTxt = operative.file_formats ? operative.file_formats.join(" / ") : "the format your sources require";
    const sizeTxt = operative.file_max_kb ? "each ≤ " + operative.file_max_kb + " KB" : "within the size limit in your sources";
    push("Scan every document clearly (" + fmtTxt + ", " + sizeTxt + ")" + (operative.photo_max_kb ? "; photograph ≤ " + operative.photo_max_kb + " KB" : "") + "; check each scan is readable at 100% zoom.", D ? addDays(D, -5) : null, "standard");
    push("Verify your name spelling matches exactly across Aadhaar, marksheet and bank account.", D ? addDays(D, -5) : null, "standard");
    push("Submit personally on the official portal (Sathi Cross-Check never submits for you) and save the acknowledgement.", D ? addDays(D, -2) : null, "standard");
    if (V) push("Follow up institute (L1) verification with your nodal officer before it closes.", V, "standard");
    items.sort((a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : 1);
    if (todayISO) for (const it of items) it.overdue = !!(it.due && it.due < todayISO);
    return items;
  }

  const SAMPLE_PACK = {
    profile: {
      applicationType: "fresh", category: "OBC", state: "Gujarat", courseLevel: "Diploma",
      documentsInHand: ["Aadhaar Card", "Income Certificate", "Marksheet", "Bank Passbook"],
      nameAadhaar: "Swarnnim Agnihotri", nameMarksheet: "Swarnim Agnihotri", nameBank: "Swarnnim Agnihotri",
      incomeCertIssueDate: "2025-04-20", bankSeeded: "no"
    },
    sources: [
      { name: "Source A — NSP Scheme Card (sample)",
        text: "NSP Post-Matric Scholarship 2027-28. The last date for student submission is 31 October 2027. Institute verification closes on 15 November 2027. Required documents to upload: Aadhaar Card, Income Certificate, Caste Certificate, Marksheet and Bank Passbook. Upload each file in PDF or JPEG format, maximum 200 KB per file. The income certificate must be issued after 1 April 2027. Students with family income below the scheme limit are eligible to apply." },
      { name: "Source B — State Portal Notice (sample)",
        text: "State Scholarship Portal notice. Last date to apply: 15 November 2027. Documents required: Aadhaar Card, Income Certificate, Caste Certificate, Marksheet, Bank Passbook and Bonafide Certificate. All uploads must be PDF only, file size maximum 100 KB. The income certificate is valid for two years from the date of issue." },
      { name: "Source C — Institute Notice (sample)",
        text: "Institute scholarship cell notice. Submit your application at the institute help desk by 20 October 2027. Institute verification last date is 30 November 2027. Attach the Fee Receipt along with Aadhaar Card, Income Certificate, Caste Certificate, Marksheet and Bank Passbook documents. Photograph must be uploaded in JPEG format, maximum 50 KB." }
    ]
  };

  return { TEMPLATES, extractFacts, crossCheck, buildChecklist, fmtDate, addDays, normName, SAMPLE_PACK };
});
