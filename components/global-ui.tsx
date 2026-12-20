"use client";
// Shared pieces for the global screens, plus the country filter every
// other screen should use instead of writing GB and IE into a <select>.
import { qk, useQuery } from "@/lib/cache";
import { TIER_LABEL, countryLabel, type Country, type Tier } from "@/lib/global";
import { globalRepo } from "@/lib/global-repo";
import { Pill } from "@/components/ui";

export function useRegistry() {
  return useQuery(qk("global"), () => globalRepo().global());
}

export function TierPill({ tier }: { tier: Tier }) {
  return <Pill tone={tier === "full" ? "green" : tier === "basics" ? "teal" : "neutral"}>
    {TIER_LABEL[tier]}</Pill>;
}

/** A country filter built from the registry. Countries with people or a
 *  pack come first; the long tail stays available, because a Dutch signup
 *  shouldn’t be unfilterable just because nobody marketed to them. */
export function CountrySelect({ value, onChange, allLabel = "All countries", only }: {
  value: string; onChange: (v: string) => void; allLabel?: string;
  /** Restrict to codes actually present in the data, when a screen knows. */
  only?: string[];
}) {
  const { data } = useRegistry();
  const registry = data?.countries ?? [];
  const present = only ? new Set(only.filter(Boolean)) : null;
  const interesting = (c: Country) =>
    c.tier !== "universal" || c.storeAvailable || Boolean(present?.has(c.code));
  const rows = present && present.size
    ? registry.filter((c) => present.has(c.code))
    : [...registry.filter(interesting), ...registry.filter((c) => !interesting(c))];
  // Codes in the data that the registry doesn’t know (or a registry that
  // hasn’t loaded) still need to be selectable, labelled as themselves.
  const extra = [...(present ?? [])].filter((code) => !registry.some((c) => c.code === code));
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Country">
      <option value="">{allLabel}</option>
      {rows.map((c) => <option key={c.code} value={c.code}>{countryLabel(c.code)}</option>)}
      {extra.map((code) => <option key={code} value={code}>{countryLabel(code)}</option>)}
      {!rows.length && !extra.length && value && <option value={value}>{countryLabel(value)}</option>}
    </select>
  );
}

export function Field({ label, hint, children }: {
  label: string; hint?: string; children: React.ReactNode;
}) {
  return <div className="field"><label>{label}</label>{children}
    {hint && <span className="muted small">{hint}</span>}</div>;
}

/** Multi-country picker from the registry: store-available and selected
 *  countries as chips, the rest behind one select. Replaces the GB/IE
 *  button pairs — a country is data now, and SQL checks the registry. */
export function CountryChips({ value, onChange, everywhere }: {
  value: string[]; onChange: (v: string[]) => void; everywhere?: boolean;
}) {
  const { data } = useRegistry();
  const registry = data?.countries ?? [];
  const chips = registry.filter((c) => c.storeAvailable || value.includes(c.code));
  const rest = registry.filter((c) => !chips.some((x) => x.code === c.code));
  if (!registry.length)
    return <span className="muted small">{value.join(", ") || "Everywhere"} — the registry hasn’t loaded, so this can’t be edited safely.</span>;
  return <div className="row">
    {everywhere && <button type="button" className={`btn small${!value.length ? " primary" : ""}`}
      onClick={() => onChange([])}>Everywhere</button>}
    {chips.map((c) => {
      const on = value.includes(c.code);
      return <button key={c.code} type="button" aria-pressed={on}
        className={`btn small${on ? " primary" : ""}`}
        onClick={() => onChange(on ? value.filter((x) => x !== c.code) : [...value, c.code])}>
        {on ? "✓ " : ""}{countryLabel(c.code)}</button>;
    })}
    <select value="" aria-label="Add a country from the registry" style={{ width: "auto" }}
      onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
      <option value="">Add from registry…</option>
      {rest.map((c) => <option key={c.code} value={c.code}>{countryLabel(c.code)}</option>)}
    </select>
  </div>;
}
