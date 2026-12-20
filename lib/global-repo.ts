// Same demo/live split as the rest of the panel, kept in its own file so
// the countries and payments screens don't have to touch lib/repository.ts
// while other work is in flight there.
import type { GlobalRepository } from "./global";
import { DemoGlobalRepository } from "./global-demo";
import { SupabaseGlobalRepository } from "./global-supabase";
import { isDemoMode } from "./repository";

let instance: GlobalRepository | null = null;
export function globalRepo(): GlobalRepository {
  if (!instance) instance = isDemoMode() ? new DemoGlobalRepository() : new SupabaseGlobalRepository();
  return instance;
}
