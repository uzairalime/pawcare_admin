"use client";
// Load-once query cache (user requirement: data should be loaded only once).
//
// Every read goes through query(key, fetcher). The key carries the resource
// plus its date range and filters, so:
//   * switching tabs/routes never refetches — the cache is a module
//     singleton that survives client navigation;
//   * concurrent calls for the same key share one in-flight promise;
//   * changing the global date range produces new keys (fresh numbers),
//     while returning to a range you've already seen is instant;
//   * mutations call invalidate(prefix) so only affected resources reload;
//   * an explicit Refresh button calls invalidateAll() + refetch.
// Entries also carry a TTL (default 5 minutes) so a panel left open all
// afternoon doesn't quietly show this morning's support queue as current.

import { useCallback, useEffect, useState } from "react";

type Entry = { at: number; promise: Promise<unknown> };
const store = new Map<string, Entry>();
const listeners = new Set<() => void>();
let generation = 0;

export const DEFAULT_TTL_MS = 5 * 60 * 1000;

export function query<T>(key: string, fetcher: () => Promise<T>, ttl = DEFAULT_TTL_MS): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.promise as Promise<T>;
  const promise = fetcher().catch((e) => { store.delete(key); throw e; });
  store.set(key, { at: Date.now(), promise });
  return promise;
}

export function invalidate(prefix: string): void {
  for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
  generation++; listeners.forEach((l) => l());
}
export function invalidateAll(): void { store.clear(); generation++; listeners.forEach((l) => l()); }
export function cacheSize(): number { return store.size; }

/** Stable key builder: resource + range + filters, order-independent. */
export function qk(resource: string, parts: Record<string, unknown> = {}): string {
  const sorted = Object.keys(parts).sort().map((k) => `${k}=${JSON.stringify(parts[k] ?? null)}`);
  return [resource, ...sorted].join("|");
}

export interface QueryState<T> { data: T | null; loading: boolean; error: string | null; refresh: () => void }

export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, ttl?: number): QueryState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gen, setGen] = useState(generation);

  useEffect(() => {
    const l = () => setGen(generation);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  useEffect(() => {
    if (!key) { setLoading(false); return; }
    let alive = true;
    // Cached entries resolve in a microtask, so no spinner flash on tab switches.
    const cached = store.has(key);
    if (!cached) setLoading(true);
    query(key, fetcher, ttl)
      .then((d) => { if (alive) { setData(d); setError(null); setLoading(false); } })
      .catch((e: unknown) => { if (alive) { setError(e instanceof Error ? e.message : String(e)); setLoading(false); } });
    return () => { alive = false; };
    // fetcher is captured per key by design; the key encodes every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, gen]);

  const refresh = useCallback(() => { if (key) invalidate(key); }, [key]);
  return { data, loading, error, refresh };
}
