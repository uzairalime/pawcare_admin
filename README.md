# Pet365 Admin — the admin website

The control room for Pet365: users and pets, subscriptions, content and
contact details, reference data, support, privacy deadlines, trust and
safety, operations and the audit log. It's a standalone Next.js website,
deliberately separate from the Flutter consumer app — no admin code, screen
or credential ever ships inside the app people download.

The product was renamed from PawCare to Pet365 on 21 Dec 2026. User-facing
copy says Pet365; plumbing identifiers deliberately still say pawcare (this
folder, the package name, storage keys, store product IDs and the
`pawcare.example` placeholder the database rejects).

It matches the approved admin prototype section for section. The mapping,
including the few things that can't match and why, lives in
[`docs/prototype-parity.md`](docs/prototype-parity.md).

## Run it

```bash
cd pawcare_admin
npm install
npm run dev
```

Open http://localhost:3100 and choose **Continue with demo data**. Demo mode
is the default and the whole panel works in it: the sample data is dated, so
the global date range (Today through All time, plus Custom) genuinely
recomputes every stat, chart, funnel and time-based list, while users,
config and roles always show now. Mutations really happen in memory —
publish a config, break glass on Milo, lift a block — and they really append
to the audit log. Nothing persists across a reload, and no real person or
pet appears anywhere.

Other commands:

```bash
npm run typecheck   # strict TypeScript
npm run lint
npm run build       # production build
npm start           # serve the build on :3100
```

## Demo versus live

One interface (`lib/repository.ts`), two implementations:

- `lib/demo/repository.ts` — deterministic dated sample data.
- `lib/supabase/repository.ts` — written against the tested schema v3.2
  admin views and RPCs (`admin_user_directory`, `admin_pet_metadata`,
  `admin_stats_*`, break-glass, config publish/rollback, append-only audit).
  It hasn't met a live Supabase project yet, because none exists. Copy
  `.env.example` to `.env.local`, fill in the project URL and anon key, set
  `NEXT_PUBLIC_ADMIN_DEMO_MODE=false`, and the same screens read real data.

RevenueCat, PostHog EU and Sentry EU show as not connected until their keys
exist. Revenue stays "—" rather than invented, paywall views stay hatched in
the funnel, and crashes stay blank. That's on purpose.

## Caching: data loads only once

Every read goes through `lib/cache.ts`, keyed by resource plus date range and
filters. Switching tabs or routes never refetches. Concurrent calls for the
same key share one request. Changing the date range fetches the new range
once, and returning to a range you've already seen is instant. Mutations
invalidate only the resources they touched (plus the audit log), the
**Refresh data** button is the explicit escape hatch, and a five-minute TTL
stops a panel left open all afternoon from presenting this morning's support
queue as current. Break-glass data is never cached at all — it lives in
component state and dies with the grant.

## Security rules the code keeps visible

The schema was tested 184/184 locally, and this client doesn't pretend to
have doors the database doesn't offer:

- Admins sit on an allowlist (`admin_users`) and every check in Postgres
  also demands TOTP (aal2) in the JWT. A stolen password alone buys nothing.
- There's no direct access to `pets`, `profiles` or the medical record.
  The panel reads permission-checked metadata views; medication names,
  conditions, doctor details, documents, photos and the full microchip come
  only through break-glass — one pet, a real reason, time-boxed, read-only,
  owner notified, and every grant and read audited.
- The audit log is append-only. No edit or delete UI exists anywhere,
  because the database would refuse it anyway.
- The browser holds only the anon key plus the admin's own JWT. No
  service-role key, no secrets in the repo (`.env.example` only), and
  integrations show status, never credentials.
- Apple and Google own prices; the panel controls what's offered and has no
  write path to a price. The database refuses a config that paywalls
  reminders or locks existing records, and the form surfaces that refusal
  instead of hiding it.
- No impersonation, no session replay, no medical text in analytics.

## Structure

```
app/            routes: overview, users/[id], analytics, subscriptions,
                content, reference, support, messaging, privacy, trust,
                operations, settings, login
components/     shell (nav + global date range) and the UI kit
lib/            types, cache, range, repository interface,
                demo/ and supabase/ implementations, generated DB types
docs/           prototype parity checklist
```

## What still needs live accounts

Supabase in Frankfurt with the schema applied, real TOTP enrolment reaching
`current_admin_role()`, RevenueCat sandbox purchases and webhook secret,
PostHog EU and Sentry EU keys, FCM/APNs and Resend delivery, and a restore
test against a real backup. Until then this is a complete, honest panel
running on sample data — not a claim that production exists.
