// Demo settings and legal documents. The surface, the bounds and the
// refusals are the live ones — this store runs the same validator SQL runs,
// rejects the same unknown keys, and won't publish legal text without a
// dated solicitor check — because demo mode that says yes to everything
// teaches the owner things live won't do.
//
// What is demo about it is the values, and they're obvious: pawcare.example
// contact details (live SQL refuses those outright), a terms version whose
// text says it's demo text, and a draft deliberately left stale so the
// history screen has something real to warn about. Nothing here persists
// across a reload.
import {
  CONFIG_DEFAULTS, KILL_SWITCHES, applySettingsPatch, checkAnnouncement,
  checkKillSwitch, cloneConfig, hasPlaceholder, validateConfig,
  type AppConfig, type AppSettingsData, type ConfigVersionRow, type SettingsPatch,
} from "../app-settings";
import {
  checkLegalDraft, checkLegalPublish,
  type LegalData, type LegalDocument, type LegalDraftInput, type LegalVersion,
} from "../legal";
import { addDays, today } from "../range";
import type { Announcement, AuditEntry, FeatureFlag } from "../types";

type Log = (action: string, targetType: string, target: string, reason: string | null,
  before?: string, after?: string) => void;

const at = (ago: number, time = "10:24:00") => `${addDays(today(), -ago)}T${time}Z`;

/** SQL defaults, with demo-obvious contact values and the two fields that
 *  honestly don't exist yet left empty, so both states get exercised. */
function demoConfig(): AppConfig {
  const c = cloneConfig(CONFIG_DEFAULTS);
  c.contact = {
    support_email: "support@pawcare.example",
    privacy_email: "privacy@pawcare.example",
    support_hours: "Monday to Friday, 9am–5pm UK/Ireland time (demo)",
    website: "https://pawcare.example",
    company_name: "PawCare Ltd (demo)",
    company_address: "1 Demo Street, London (demo address)",
  };
  c.legal = {
    terms_url: "https://pawcare.example/terms",
    privacy_url: null, refund_url: null,
    eu_representative: null,
  };
  return c;
}

const DEMO_TERMS = `# PawCare terms of service — demo text

> **This is demo text, and it says so on purpose.** No real terms exist
> yet. This version is here so the panel and the app can show a published
> document, an acceptance and a material change without anybody inventing
> clauses that look real. The real text needs a UK/Irish solicitor.

## What a published version looks like

Owners see the version label, the day it published, and — once they've
accepted — the day they accepted it. The text renders from the database,
so there's one source of truth and no web copy drifting away from it.

## Material and minor

- A **material** change asks everybody to read the summary and accept again.
- A **minor** one — a typo, a clearer sentence — simply becomes the current
  text, and nobody gets gated for a comma.

Neither kind blocks records, SOS or export. Somebody who won't accept new
terms still gets their dog's vaccination history out.

## The gate

Publishing needs a dated solicitor check and no placeholders left in the
text. Try publishing the privacy draft in this demo: the panel explains
what's missing, and the database would refuse it anyway.
`;

const DEMO_REFUND_DRAFT = `# PawCare refund policy

> **DRAFT — demo copy of the shape, not the real policy.** The real draft
> is 13,917 characters from docs/refund-policy.md, unchecked, with its
> bracketed details still in it. This short version keeps those brackets
> so the publish gate has something honest to refuse.

*Last updated: [date of publication].*

The short version: if you change your mind within 14 days, you get your
money back without an argument. Within 30 days we'll still help, no
questions asked. Duplicate charges and our mistakes get fixed whenever
they happen, and your pets' records are never locked behind a payment.

To withdraw, use the withdrawal route in the app under Settings, then
Plan — or simply email [support email] and say you'd like to withdraw.
[company name and address] is the trader for these purposes.
`;

const NOT_WRITTEN = (what: string) => `# ${what} — not written yet

No real text exists yet, and this draft says so rather than wearing
invented clauses. The publish gate refuses it until a solicitor-checked
version replaces it.
`;

export class DemoSettingsStore {
  private versions: ConfigVersionRow[];
  private flags: FeatureFlag[];
  private announcements: Announcement[];
  private documents: LegalDocument[];
  private counter = 0;

  constructor(private log: Log, private auditLog: () => AuditEntry[]) {
    const live = demoConfig();
    const older = demoConfig();
    older.contact.support_hours = "Monday to Friday, 10am–4pm (demo)";
    older.paywall.free_pet_limit = 2;
    older.reminders.vaccine_lead_days = [7, 0];
    const stale = cloneConfig(older);
    stale.paywall.free_pet_limit = 3;
    const first = demoConfig();
    first.contact.support_hours = null;
    first.links.invite_expiry_days = 0;
    first.moderation.goodwill_refund_days = 30;
    this.versions = [
      { version: 4, status: "published", createdAt: at(2), publishedAt: at(2), createdBy: "uzair@pawcare.example (demo)",
        note: "Support hours extended, vaccine leads widened to a fortnight (demo)", rolledBackFrom: null,
        config: live, placeholder: true },
      // Saved before v4 published, so it still carries v3's hours and leads.
      // Publishing it would quietly revert both, which is what the history
      // screen warns about.
      { version: 3, status: "draft", createdAt: at(10), publishedAt: null, createdBy: "uzair@pawcare.example (demo)",
        note: "Try three free pets for launch week? (demo draft)", rolledBackFrom: null,
        config: stale, placeholder: true },
      { version: 2, status: "superseded", createdAt: at(18), publishedAt: at(18), createdBy: "uzair@pawcare.example (demo)",
        note: "Contact details filled in for the demo", rolledBackFrom: null, config: older, placeholder: true },
      { version: 1, status: "superseded", createdAt: at(40), publishedAt: at(40), createdBy: "seed",
        note: "Initial config (demo)", rolledBackFrom: null, config: first, placeholder: true },
    ];
    this.flags = KILL_SWITCHES.map((k, i) => ({
      key: k.key, description: k.description, enabled: true,
      rollout: k.key === "travel_planning" ? 50 : 100,
      countries: [], updated: addDays(today(), -(7 + i * 6)),
    }));
    this.announcements = [
      { id: "an-demo-1", title: "Travel countdown is live (demo)",
        body: "Plan GB and EU trips from real vaccine dates, with the certificate window worked out for you.",
        severity: "info", countries: ["GB", "IE"], minAppVersion: null, maxAppVersion: null,
        linkUrl: null, starts: addDays(today(), -4), ends: addDays(today(), 20), status: "published" },
      { id: "an-demo-2", title: "Planned maintenance window (demo draft)",
        body: "PawCare will be read-only for about an hour while we move the database. Reminders still fire.",
        severity: "warning", countries: [], minAppVersion: null, maxAppVersion: null,
        linkUrl: null, starts: addDays(today(), 14), ends: addDays(today(), 16), status: "draft" },
    ];
    const version = (v: Partial<LegalVersion> & Pick<LegalVersion, "id" | "documentKey" | "version" | "versionLabel" | "status" | "bodyMarkdown">): LegalVersion => ({
      summaryOfChanges: null, isMaterial: true, solicitorChecked: false,
      solicitorCheckedOn: null, createdAt: at(20), updatedAt: at(20),
      publishedAt: null, createdBy: "uzair@pawcare.example (demo)", ...v,
    });
    this.documents = [
      { key: "terms", title: "Terms of service", requiresAcceptance: true, sortOrder: 1,
        acceptedCurrent: 41, acceptedEver: 47,
        versions: [
          version({ id: "legal-demo-terms-2", documentKey: "terms", version: 2, versionLabel: "demo-1.1-draft",
            status: "draft", bodyMarkdown: DEMO_TERMS.replace("demo text", "demo text, second draft"),
            summaryOfChanges: "Demo: clearer wording about household sharing, and the export promise spelled out.",
            isMaterial: true, createdAt: at(3), updatedAt: at(3) }),
          version({ id: "legal-demo-terms-1", documentKey: "terms", version: 1, versionLabel: "demo-1.0",
            status: "published", bodyMarkdown: DEMO_TERMS,
            summaryOfChanges: "First published demo version.",
            solicitorChecked: true, solicitorCheckedOn: addDays(today(), -24),
            createdAt: at(26), updatedAt: at(20), publishedAt: at(20) }),
        ] },
      { key: "privacy", title: "Privacy policy", requiresAcceptance: true, sortOrder: 2,
        acceptedCurrent: 0, acceptedEver: 0,
        versions: [version({ id: "legal-demo-privacy-1", documentKey: "privacy", version: 1,
          versionLabel: "draft-not-written", status: "draft",
          bodyMarkdown: NOT_WRITTEN("Privacy policy"),
          summaryOfChanges: "Placeholder draft. No real text exists yet." })] },
      { key: "refund", title: "Refund policy", requiresAcceptance: false, sortOrder: 3,
        acceptedCurrent: 0, acceptedEver: 0,
        versions: [version({ id: "legal-demo-refund-1", documentKey: "refund", version: 1,
          versionLabel: "draft-2026-12-20", status: "draft", bodyMarkdown: DEMO_REFUND_DRAFT,
          summaryOfChanges: "First draft, from docs/refund-policy.md. Needs the UK/Irish solicitor check and the bracketed details." })] },
    ];
    // One real-looking audit row, so the before/after view isn't empty
    // until somebody publishes something.
    this.log("config.published", "app_config", "4",
      "Support hours extended, vaccine leads widened to a fortnight (demo)",
      JSON.stringify(older), JSON.stringify(live));
  }

  private published(): ConfigVersionRow {
    const row = this.versions.find((v) => v.status === "published");
    if (!row) throw new Error("No published app config to patch");
    return row;
  }
  publishedConfig(): AppConfig { return this.published().config; }

  appSettings(): AppSettingsData {
    return {
      versions: [...this.versions].sort((a, b) => b.version - a.version),
      flags: this.flags, ignoredFlagKeys: [],
      announcements: this.announcements,
      audit: this.auditLog().filter((a) => /^(config|feature_flag|announcement|legal)\./.test(a.action)),
      auditNote: null,
    };
  }

  saveSettings(patch: SettingsPatch, note: string, publish: boolean): ConfigVersionRow {
    const before = this.published();
    const config = applySettingsPatch(before.config, patch, note, { demo: true });
    const row: ConfigVersionRow = {
      version: Math.max(...this.versions.map((v) => v.version)) + 1,
      status: "draft", createdAt: new Date().toISOString(), publishedAt: null,
      createdBy: "uzair@pawcare.example (demo)", note: note.trim(),
      rolledBackFrom: null, config, placeholder: hasPlaceholder(config),
    };
    this.versions.push(row);
    this.log("config.draft_saved", "app_config", String(row.version), note.trim(), undefined, JSON.stringify(config));
    if (publish) this.publishConfig(row.version, note.trim());
    return row;
  }

  publishConfig(version: number, reason?: string): void {
    const row = this.versions.find((v) => v.version === version && v.status !== "published");
    if (!row) throw new Error(`Config version ${version} not found`);
    // Publish re-validates, exactly as SQL does, so a draft saved before a
    // bound existed can't walk around it.
    const errors = validateConfig(row.config, { demo: true });
    const first = Object.values(errors)[0];
    if (first) throw new Error(first.replace(/\.$/, ""));
    const before = this.published();
    before.status = "superseded";
    row.status = "published";
    row.publishedAt = new Date().toISOString();
    this.log("config.published", "app_config", String(version), reason ?? row.note,
      JSON.stringify(before.config), JSON.stringify(row.config));
  }

  rollbackConfig(version: number, reason: string): void {
    if (reason.trim().length < 5) throw new Error("Rollback needs a reason");
    const src = this.versions.find((v) => v.version === version);
    if (!src) throw new Error(`Config version ${version} not found`);
    const errors = validateConfig(src.config, { demo: true });
    const first = Object.values(errors)[0];
    if (first) throw new Error(first.replace(/\.$/, ""));
    const row: ConfigVersionRow = {
      version: Math.max(...this.versions.map((v) => v.version)) + 1,
      status: "draft", createdAt: new Date().toISOString(), publishedAt: null,
      createdBy: "uzair@pawcare.example (demo)",
      note: `Rollback to v${version}: ${reason.trim()}`,
      rolledBackFrom: version, config: cloneConfig(src.config),
      placeholder: src.placeholder,
    };
    this.versions.push(row);
    this.log("config.rollback_created", "app_config", String(row.version), reason.trim());
    this.publishConfig(row.version, reason.trim());
  }

  setFeatureFlag(key: string, enabled: boolean, rollout: number, countries: string[]): void {
    checkKillSwitch(key, rollout, countries);
    const f = this.flags.find((x) => x.key === key);
    if (!f) throw new Error(`Unknown feature flag ${key}`);
    const before = JSON.stringify({ key, enabled: f.enabled, rollout_percent: f.rollout, country_codes: f.countries });
    f.enabled = enabled; f.rollout = rollout; f.countries = countries; f.updated = today();
    this.log("feature_flag.set", "feature_flag", key, null, before,
      JSON.stringify({ key, enabled, rollout_percent: rollout, country_codes: countries }));
  }

  saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }): void {
    checkAnnouncement(a);
    const { id, ...rest } = a;
    const existing = id ? this.announcements.find((x) => x.id === id) : undefined;
    if (existing) Object.assign(existing, rest);
    else this.announcements.unshift({ ...rest, id: `an-demo-${++this.counter + 10}` });
    this.log("announcement.save", "announcement", a.title, null, undefined,
      JSON.stringify({ status: a.status, severity: a.severity, countries: a.countries, starts: a.starts, ends: a.ends }));
  }

  legal(): LegalData {
    return {
      documents: this.documents,
      audit: this.auditLog().filter((a) => a.action.startsWith("legal.")),
      auditNote: null,
    };
  }

  saveLegalDraft(input: LegalDraftInput): LegalVersion {
    checkLegalDraft(input);
    const doc = this.documents.find((d) => d.key === input.documentKey);
    if (!doc) throw new Error(`Unknown legal document ${input.documentKey} — terms, privacy or refund`);
    const label = input.versionLabel.trim();
    if (doc.versions.some((v) => v.versionLabel === label && v.id !== input.versionId))
      throw new Error(`This document already has a version labelled “${label}”. Labels are unique per document, because an acceptance has to point at exactly one text.`);
    const fields = {
      versionLabel: label, bodyMarkdown: input.bodyMarkdown,
      summaryOfChanges: input.summaryOfChanges?.trim() || null,
      isMaterial: input.isMaterial, solicitorChecked: input.solicitorChecked,
      solicitorCheckedOn: input.solicitorChecked ? input.solicitorCheckedOn : null,
      updatedAt: new Date().toISOString(),
    };
    let row: LegalVersion;
    if (input.versionId) {
      const existing = doc.versions.find((v) => v.id === input.versionId && v.status === "draft");
      if (!existing)
        throw new Error("That draft isn't here any more, or it's already published — published legal text doesn't get edited, it gets a new version");
      Object.assign(existing, fields);
      row = existing;
    } else {
      row = {
        id: `legal-demo-${input.documentKey}-${++this.counter + 10}`,
        documentKey: input.documentKey,
        version: Math.max(0, ...doc.versions.map((v) => v.version)) + 1,
        status: "draft", createdAt: new Date().toISOString(), publishedAt: null,
        createdBy: "uzair@pawcare.example (demo)", ...fields,
      };
      doc.versions.unshift(row);
    }
    this.log("legal.draft_saved", "legal_document", `${doc.key}:v${row.version}`, row.versionLabel,
      undefined, JSON.stringify({ is_material: row.isMaterial, solicitor_checked: row.solicitorChecked, characters: row.bodyMarkdown.length }));
    return row;
  }

  publishLegal(versionId: string): LegalVersion {
    for (const doc of this.documents) {
      const row = doc.versions.find((v) => v.id === versionId);
      if (!row) continue;
      checkLegalPublish(row, doc);
      const old = doc.versions.find((v) => v.status === "published");
      if (old) old.status = "superseded";
      row.status = "published";
      row.publishedAt = new Date().toISOString();
      row.updatedAt = row.publishedAt;
      doc.acceptedCurrent = 0; // nobody has accepted a version that just landed
      this.log("legal.published", "legal_document", `${doc.key}:v${row.version}`, row.summaryOfChanges,
        old ? JSON.stringify({ version: old.version, version_label: old.versionLabel }) : undefined,
        JSON.stringify({ version: row.version, version_label: row.versionLabel, is_material: row.isMaterial,
          solicitor_checked_on: row.solicitorCheckedOn, characters: row.bodyMarkdown.length }));
      return row;
    }
    throw new Error("Legal version not found");
  }
}
