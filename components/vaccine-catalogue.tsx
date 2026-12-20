"use client";
// Creating and editing one vaccine catalogue row, source and all.
//
// Two rules shape this form. First, the database only lets content.write
// leave a row in draft or in_review, so saving an approved or published
// row demotes it in the same write — the form says that plainly and asks
// for a tick, because a published row leaving the app by accident is the
// kind of surprise nobody forgives. Second, re-checking a source that
// hasn't changed shouldn't cost a demotion at all, so that lives in its
// own narrow action below rather than in this editor.
import { useState } from "react";
import { Modal, Notice, Pill, fmtDate } from "@/components/ui";
import type { ReferenceItem } from "@/lib/types";
import {
  VACCINE_KIND_LABEL, validateVaccineCatalogue,
  type VaccineCatalogueInput, type VaccineKind, type VaccineSpecies,
} from "@/lib/vaccines";

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Launch countries, plus whatever this row already says if it isn't one. */
function countryOptions(current: string): { code: string; label: string }[] {
  const base = [
    { code: "GB", label: "GB — United Kingdom" },
    { code: "IE", label: "IE — Ireland" },
  ];
  return base.some((c) => c.code === current) || !current
    ? base : [...base, { code: current, label: current }];
}

export interface VaccineEditorTarget {
  item?: ReferenceItem;   // absent means a new draft
  country?: string;       // prefill for "add the first Irish row"
}

export function VaccineCatalogueEditor({ target, onClose, onSave }: {
  target: VaccineEditorTarget;
  onClose: () => void;
  onSave: (input: VaccineCatalogueInput) => Promise<void>;
}) {
  const item = target.item;
  const v = item?.vaccine;
  const [country, setCountry] = useState(item?.country ?? target.country ?? "GB");
  const [species, setSpecies] = useState<VaccineSpecies>(v?.species ?? "dog");
  const [localName, setLocalName] = useState(v?.localName ?? "");
  const [plainName, setPlainName] = useState(v?.plainName ?? "");
  const [vaccineKind, setVaccineKind] = useState<VaccineKind>(v?.vaccineKind ?? "vaccine");
  const [interval, setInterval] = useState(v?.typicalIntervalMonths == null ? "" : String(v.typicalIntervalMonths));
  const [travelOnly, setTravelOnly] = useState(v?.travelOnly ?? false);
  const [sortOrder, setSortOrder] = useState(String(v?.sortOrder ?? 0));
  const [sourceName, setSourceName] = useState(v?.sourceName ?? "");
  const [sourceUrl, setSourceUrl] = useState(v?.sourceUrl ?? "");
  const [checkedOn, setCheckedOn] = useState(v?.checkedOn ?? "");
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Approved loses its approval; published leaves the app entirely. Both
  // need the same explicit tick, but they deserve different sentences.
  const demotes = item?.status === "published" || item?.status === "approved";
  const published = item?.status === "published";

  async function save() {
    setError("");
    let input: VaccineCatalogueInput;
    try {
      input = validateVaccineCatalogue({
        id: item?.id, country, species, localName, plainName, vaccineKind,
        typicalIntervalMonths: interval.trim() === "" ? null : Number(interval),
        travelOnly, sortOrder: Number(sortOrder),
        sourceName: sourceName || null, sourceUrl: sourceUrl || null,
        checkedOn: checkedOn || null,
        demoteToDraft: demotes ? acknowledged : undefined,
      }, todayIso());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setBusy(true);
    try {
      await onSave(input);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, control: React.ReactNode, hint?: string) => (
    <div className="field">
      <label>{label}</label>
      {control}
      {hint && <div className="muted small" style={{ marginTop: 4 }}>{hint}</div>}
    </div>
  );

  return (
    <Modal
      wide
      title={item ? `Edit ${v?.localName ?? item.title}` : "New vaccine catalogue row"}
      onClose={onClose}
    >
      {!item && (
        <Notice tone="lilac">
          This starts as a <b>draft</b>, whatever you put in it. Owners only see published
          rows, and publishing needs a named vet reviewer — so a half-checked row here
          can&apos;t leak into the app by being saved.
        </Notice>
      )}
      {demotes && (
        <Notice tone="red">
          <b>
            {published
              ? "Saving takes this row out of the app."
              : "Saving loses this row's approval."}
          </b>{" "}
          The database won&apos;t let an editor change {published ? "a published" : "an approved"} row
          in place, so the save puts it back to <b>draft</b>
          {published
            ? " — the picker stops offering it, and the schedule stops answering from it, until a named vet approves it and someone publishes it again. Records owners already made keep their dates; this only changes what the app may suggest next."
            : " until a named vet approves the edited version."}
          {v?.sourceUrl && (
            <> If the source simply hasn&apos;t changed, close this and use{" "}
            <b>Re-check source</b> instead — that stamps today&apos;s date and leaves
            everything published.</>
          )}
          <label className="row" style={{ marginTop: 10, alignItems: "flex-start", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              style={{ width: "auto", marginTop: 2 }}
            />
            <span>
              I understand — {published
                ? "take it out of the app and put it back to draft."
                : "drop the approval and put it back to draft."}
            </span>
          </label>
        </Notice>
      )}
      {item && !demotes && (
        <p className="muted small" style={{ marginTop: 0 }}>
          This row is {item.status === "in_review" ? "in review" : "a draft"}, so editing it
          in place is fine — owners can&apos;t see it yet either way.
        </p>
      )}

      <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginBottom: 0 }}>
        <div>
          {field("Country", (
            <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
              {countryOptions(country).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          ), "A row answers only for its own country. Ireland never borrows a British row.")}
          {field("Species", (
            <select value={species} onChange={(e) => setSpecies(e.target.value as VaccineSpecies)} aria-label="Species">
              <option value="dog">Dog</option>
              <option value="cat">Cat</option>
            </select>
          ))}
          {field("Booklet name (what the card says)", (
            <input value={localName} onChange={(e) => setLocalName(e.target.value)} placeholder="e.g. DHPPi" />
          ), "Unique per country and species — the database refuses a second row with this name.")}
          {field("Plain English", (
            <input value={plainName} onChange={(e) => setPlainName(e.target.value)}
              placeholder="e.g. Distemper, hepatitis, parvovirus, parainfluenza" />
          ))}
          {field("Kind", (
            <select value={vaccineKind} onChange={(e) => setVaccineKind(e.target.value as VaccineKind)} aria-label="Kind">
              {Object.entries(VACCINE_KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          ))}
        </div>
        <div>
          {field("Typical interval, months (optional)", (
            <input value={interval} onChange={(e) => setInterval(e.target.value)}
              inputMode="numeric" placeholder="Blank = don't suggest a date" />
          ), "Only a fallback suggestion when there's no date on the card. The vet's date always wins.")}
          {field("Sort order in the picker", (
            <input value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} inputMode="numeric" />
          ))}
          <div className="field">
            <label className="row" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={travelOnly} onChange={(e) => setTravelOnly(e.target.checked)}
                style={{ width: "auto" }} />
              <span>Travel only</span>
            </label>
            <div className="muted small" style={{ marginTop: 4 }}>
              Rabies in GB and Ireland, for instance: needed to travel, never &ldquo;overdue&rdquo; at home.
            </div>
          </div>
        </div>
      </div>

      <h3>Source</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Where this name and interval came from, and when someone last actually looked.
        A row without a source can sit in draft, but it can&apos;t be marked checked, and a
        published one carries a &ldquo;no source yet&rdquo; pill until it has one.
      </p>
      {field("Source name", (
        <input value={sourceName} onChange={(e) => setSourceName(e.target.value)}
          placeholder="e.g. WSAVA vaccination guidelines" />
      ))}
      {field("Source link", (
        <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)}
          placeholder="https://…" inputMode="url" />
      ))}
      {field("Checked on", (
        <input type="date" value={checkedOn} max={todayIso()}
          onChange={(e) => setCheckedOn(e.target.value)} aria-label="Checked on" />
      ), "Needs the link above — a date checked against nothing would be a small lie in a clinical table.")}

      {error && <Notice tone="red">{error}</Notice>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" disabled={busy || (demotes && !acknowledged)}
          onClick={() => void save()}>
          {busy ? "Saving…"
            : !item ? "Save draft"
            : published ? "Save and unpublish"
            : demotes ? "Save and drop approval"
            : "Save changes"}
        </button>
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        {demotes && !acknowledged && (
          <span className="muted small">Tick the box above first — this one has consequences.</span>
        )}
      </div>
    </Modal>
  );
}

/**
 * The common case, kept narrow: the source hasn't changed, so stamp today
 * and touch nothing else. It goes through admin_mark_reference_checked,
 * which is why a published row stays published.
 */
export function RecheckSourceModal({ item, onClose, onConfirm }: {
  item: ReferenceItem;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = item.vaccine?.sourceUrl ?? item.sourceUrl ?? null;
  const name = item.vaccine?.sourceName ?? (item.source || null);
  return (
    <Modal title={`Re-check the source for ${item.title}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        Open the source, confirm the name and interval still say what this row says, then
        stamp it. Only the checked date moves — the row keeps its status
        {item.status === "published" ? ", so owners never lose it" : ""}, and the audit log
        records who looked.
      </p>
      <div className="stat-list" style={{ marginBottom: 14 }}>
        <div>
          <span>Source</span>
          <b style={{ fontSize: 15 }}>{name ?? "Not named"}</b>
          {url && (
            <div className="small" style={{ marginTop: 4, wordBreak: "break-all" }}>
              <a href={url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{url}</a>
            </div>
          )}
        </div>
        <div>
          <span>Last checked</span>
          <b style={{ fontSize: 15 }}>{item.checkedOn ? fmtDate(item.checkedOn) : "Never"}</b>
          {item.stale && <div style={{ marginTop: 4 }}><Pill tone="red">Stale</Pill></div>}
        </div>
      </div>
      {!url && (
        <Notice tone="amber">
          There&apos;s no source link on this row yet, so the database won&apos;t stamp a checked
          date against nothing. Add the source in the editor first
          {item.status === "published" ? " — and note that editing a published row unpublishes it until a vet approves it again" : ""}.
        </Notice>
      )}
      {error && <Notice tone="red">{error}</Notice>}
      <div className="row">
        <button className="btn primary" disabled={busy || !url} onClick={async () => {
          setBusy(true); setError("");
          try { await onConfirm(); onClose(); }
          catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          finally { setBusy(false); }
        }}>{busy ? "Stamping…" : "I checked this source today"}</button>
        <button className="btn" disabled={busy} onClick={onClose}>Not yet</button>
      </div>
    </Modal>
  );
}
