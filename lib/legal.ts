// Legal documents (0013): versioned Markdown with acceptances, not links to
// a placeholder domain. Publishing is gated in SQL — a dated solicitor
// check, no bracketed placeholders, and a summary for a material change —
// so this file restates that gate only to explain it beside the draft. The
// panel never argues with it, and it never invents clauses to make a screen
// look finished: editable doesn't mean invented.
import type { AuditEntry } from "./types";

export type LegalKey = "terms" | "privacy" | "refund";

export interface LegalVersion {
  id: string; documentKey: LegalKey; version: number; versionLabel: string;
  status: "draft" | "published" | "superseded";
  bodyMarkdown: string; summaryOfChanges: string | null;
  isMaterial: boolean; solicitorChecked: boolean;
  solicitorCheckedOn: string | null;
  createdAt: string; updatedAt: string; publishedAt: string | null;
  createdBy: string;
}
export interface LegalDocument {
  key: LegalKey; title: string; requiresAcceptance: boolean; sortOrder: number;
  versions: LegalVersion[];
  /** From admin_legal_summary: counts, deliberately without who. */
  acceptedCurrent: number; acceptedEver: number;
}
export interface LegalData { documents: LegalDocument[]; audit: AuditEntry[]; auditNote: string | null }

export interface LegalDraftInput {
  documentKey: LegalKey; versionLabel: string; bodyMarkdown: string;
  summaryOfChanges: string | null; isMaterial: boolean;
  solicitorChecked: boolean; solicitorCheckedOn: string | null;
  versionId: string | null;
}

export const LEGAL_BLURB: Record<LegalKey, string> = {
  terms: "Owners accept these, so a material change asks everybody to read the summary and accept again. It never blocks records, SOS or export — somebody who won't accept new terms still gets their dog's vaccination history out.",
  privacy: "Also accepted, and mirrored into consent records with the real version label, so Your Data and the export keep telling the whole story.",
  refund: "This one doesn't need a tap to be binding. It's a promise PawCare makes, not one owners make, so the app shows it and never gates on it. Google Play wants a written refund policy before launch.",
};

/** The exact placeholder pattern admin_publish_legal() refuses, broken out
 *  so the checklist can name what's actually still in the text. */
const PLACEHOLDERS: [RegExp, string][] = [
  [/\[support email\]/i, "[support email]"],
  [/\[date of publication\]/i, "[date of publication]"],
  [/\[company[^\]]*\]?/i, "[company …]"],
  [/pawcare\.example/i, "pawcare.example"],
  [/not written yet/i, "“not written yet”"],
];
export const placeholdersIn = (body: string): string[] =>
  PLACEHOLDERS.filter(([re]) => re.test(body)).map(([, label]) => label);

export interface GateItem { ok: boolean; label: string; detail: string }

/** What stands between this draft and owners, in the order SQL checks it. */
export function publishGate(draft: LegalDraftInput, doc: LegalDocument): GateItem[] {
  const published = doc.versions.find((v) => v.status === "published");
  const holes = placeholdersIn(draft.bodyMarkdown);
  const items: GateItem[] = [
    {
      ok: draft.solicitorChecked && Boolean(draft.solicitorCheckedOn),
      label: "Solicitor check, with the date it happened",
      detail: draft.solicitorChecked && draft.solicitorCheckedOn
        ? `Recorded as checked on ${draft.solicitorCheckedOn}. SQL takes your word for the date, which is exactly why it has to be a real one.`
        : "This is the gate that matters. A UK/Irish solicitor has to read the text first; then you record the date here. There's no override in the panel and none in the database.",
    },
    {
      ok: holes.length === 0,
      label: "No placeholders left in the text",
      detail: holes.length
        ? `Still in there: ${holes.join(", ")}. Fill them in before owners are asked to agree to it.`
        : "No bracketed details, no pawcare.example, nothing saying “not written yet”.",
    },
  ];
  if (draft.isMaterial && published)
    items.push({
      ok: Boolean(draft.summaryOfChanges?.trim()),
      label: "Summary of what changed",
      detail: draft.summaryOfChanges?.trim()
        ? "Owners read this summary first, with the full text one tap away."
        : "A material change needs one, because that summary is what owners read before accepting again.",
    });
  items.push({
    ok: draft.bodyMarkdown.trim().length > 0 && draft.versionLabel.trim().length > 0,
    label: "A version label and some text",
    detail: `${draft.bodyMarkdown.length.toLocaleString()} characters of Markdown. Published text is immutable afterwards — changing it means a new version, which is what makes an acceptance mean something.`,
  });
  return items;
}
export const gateClear = (items: GateItem[]) => items.every((i) => i.ok);

/** admin_save_legal_draft() plus the table checks, for demo mode and for
 *  catching a mistake before a round trip. */
export function checkLegalDraft(d: LegalDraftInput, today = new Date().toISOString().slice(0, 10)): void {
  if (!["terms", "privacy", "refund"].includes(d.documentKey))
    throw new Error(`Unknown legal document ${d.documentKey} — terms, privacy or refund`);
  if (d.solicitorChecked && !d.solicitorCheckedOn)
    throw new Error("A solicitor check needs the date it happened");
  if (d.solicitorCheckedOn && d.solicitorCheckedOn > today)
    throw new Error("That solicitor-check date is in the future. Record the check when it has happened, not when it's booked.");
  const label = d.versionLabel.trim();
  if (label.length < 1 || label.length > 60)
    throw new Error("The version label must be 1 to 60 characters — owners see it as “Version 1.0”.");
  if (!d.bodyMarkdown.trim()) throw new Error("The draft has no text in it yet.");
  if (d.bodyMarkdown.length > 200000)
    throw new Error(`That text runs to ${d.bodyMarkdown.length.toLocaleString()} characters and the database takes 200,000.`);
  if ((d.summaryOfChanges ?? "").length > 2000)
    throw new Error("The summary of changes takes 2,000 characters. It's what owners read first, so shorter is kinder anyway.");
}

/** admin_publish_legal()'s refusals, word for word, so demo mode says the
 *  same thing live would. */
export function checkLegalPublish(v: LegalVersion, doc: LegalDocument): void {
  if (v.status !== "draft") throw new Error("Only a draft can publish");
  if (!v.solicitorChecked)
    throw new Error(`This ${v.documentKey} version hasn't had its solicitor check. Editable doesn't mean invented — get it checked, record the date on the draft, then publish`);
  if (placeholdersIn(v.bodyMarkdown).length)
    throw new Error("This draft still carries bracketed placeholders. Fill them in before owners are asked to agree to it");
  if (v.isMaterial && !(v.summaryOfChanges ?? "").trim()
      && doc.versions.some((x) => x.status === "published"))
    throw new Error("A material change needs a summary of what changed — that summary is what owners read before accepting again");
}

export const publishedOf = (doc: LegalDocument) => doc.versions.find((v) => v.status === "published");
export const draftsOf = (doc: LegalDocument) => doc.versions.filter((v) => v.status === "draft");
