# Admin live test — 20 Dec 2026 (overnight)

The admin panel now runs against the real Supabase project, with a real
TOTP-verified (aal2) session, and every number it showed at the end of the
night matched an independent SQL count taken seconds later. Before this
pass the live layer had never met a real project, and it showed: the
overview would have read zeroes for pets and premium, active users would
have silently come back empty (the client sent `p_bucket`, the RPC wants
`p_granularity`, and the error was swallowed), break-glass would have
returned an empty card, and maintenance was hard-coded to "off" — during
an incident the screen would have lied to you.

## Getting in, and what you need to do in the morning

`uzair@yopmail.com` is now the `owner` in `admin_users`, inserted by SQL
exactly as the schema's bootstrap describes. I didn't weaken anything to
get in: I enrolled a TOTP factor on that test account through the same
repository methods the login screen calls, generated codes from the secret
in process memory only, and **unenrolled the factor when I finished**. No
factor exists on the account now (verified), and the secret was never
printed or written anywhere.

That choice is deliberate. A factor I enrolled is useless to you — you
don't have the secret, and Supabase won't show it again — so leaving it
would have locked the account out of admin entirely. Instead the login
screen now does the whole job itself:

1. Run the admin with `.env.local` filled in (it's already written locally,
   live mode on, publishable key only). The login asks for your email and
   sends a six-digit code, because PawCare accounts have no password — the
   old password-only screen could never have worked for your account.
2. After the email code, it shows a QR code. Scan it with 1Password, Apple
   Passwords or Google Authenticator, type the six digits, and you're in.
   Every later sign-in is email code, then authenticator code.

Two things to change when you're awake. **Move the owner role to a real
address you control** — `uzair@yopmail.com` is a disposable inbox anyone
can read, and the only thing protecting it now is that no authenticator is
enrolled yet. Sign in once as your Gmail (the account already exists), add
it as owner from Settings, enrol its authenticator, then deactivate the
yopmail admin. And note that `admin_users.mfa_enrolled_at` isn't stamped
by the login screen yet, so Settings may say MFA is off for an admin who
plainly just used it; that's cosmetic, since Postgres checks the JWT, not
that column.

What the aal2 gate actually does, proven live: with the admin row in place
but only an email-code session, `current_admin_role()` returned null and
the user directory returned zero rows. The same session, after TOTP,
returned `owner` and everything below.

## Counts: panel versus database

Fetched from the panel's own repository at 19:59:20 UTC, SQL at 19:59:26
UTC, after all the action tests and cleanup. Another agent was testing
the user app in parallel, which is why this ran last; nothing drifted
between the two reads, so no re-run was needed.

| Number | Panel | SQL |
|---|---|---|
| Users / user list rows | 3 | 3 |
| Active pets (dogs / cats) | 2 (1 / 1) | 2 (1 / 1) |
| Premium now | 0 | 0 |
| Shared pets | 1 | 1 |
| Devices | 0 | 0 |
| Signups, pets added in range | 3, 2 | 3, 2 |
| Doses acknowledged in range | 2 | 2 |
| Vaccines / active meds / documents / photos | 4 / 1 / 1 / 1 | 4 / 1 / 1 / 1 |
| Vet visits / care logs | 2 / 4 | 2 / 4 |
| Reminders due in range / sent | 56 / 0 | 56 / 0 |
| Public-link events in range | 23 | 23 |
| Waitlist / tickets / data requests | 1 / 0 / 0 | 1 / 0 / 0 |
| Break-glass grants | 1 | 1 |
| Job runs in range (failed) | 11 (1) | 11 (1) |
| Audit rows | 64 | 64 |
| Reference rows | 21 | 21 |
| Subscribers / grants | 0 / 0 | 0 / 0 |
| Custom range 19–21 Dec: signups / pets | 3 / 2 | 3 / 2 |
| Empty range Jan 2024: signups / care actions | 0 / 0 | 0 / 0 |
| Empty range still shows current users | 3 | 3 |

That last row matters: date filters move the in-range numbers and leave
current state alone, labelled as current, which is how the schema designed
it. KPIs also carry a real previous period now — the client asks the same
RPC for the equally long window before yours, instead of looking for
`previous_*` keys that never existed. Behind the table: 16 care actions,
32 doses in total, 58 reminders, 1 trip, 1 QR scan, and a funnel of
3 signed up → 1 added a pet → 1 first record → 1 reminder → 2 care logged
(the family member logging Milo's care is why that step grows) → 0 premium.

## What I exercised

All fifteen data calls behind the eleven views returned live data:
overview, analytics, users, user detail, subscriptions, content,
reference, support, messaging, privacy, trust, operations, audit, settings
and the users stats. Every route serves 200 from a production build in
live mode, and the login page offers the email code rather than demo data.
I have no browser, so nobody has *seen* these screens with real data —
layout with real, mostly-empty lists is still uneyeballed.

Several tables were empty, so a view returning `[]` would have proved
nothing. I seeded clearly marked temporary rows (a ticket, a data request,
a block, a store product, a failed webhook, a refunded subscription, a
waitlist signup, a lost-pet alert), proved each screen and action against
them, then deleted them. The audit rows stayed, because they're evidence.

- **Break-glass** behaves exactly as designed. The pet card shows masked
  chips only (`••••1773`); sensitive data without a grant is refused, a
  two-word reason is refused, a 30-minute grant returned Milo's real
  medication, document, photo and doctor, both the grant and the read
  landed in the audit log, and after revoking, the same read was refused
  again. Updating the audit log through the API touched zero rows, and
  even direct SQL hit the append-only trigger.
- **Config, offer and maintenance** ran the full cycle: draft (support
  hours, with the email and launch countries preserved), publish, anon
  `get_app_config()` seeing the new version, `reminders_free=false`
  refused by the database, offer saved and read back, maintenance refused
  without a message, then on — visible to anon *and* to the panel, which
  is the bug that would have hurt — then off, then a rollback whose
  published config is identical to version 1. The published version number
  is 6 now, because history is never rewritten; the contents are the
  original placeholders, trial back to 14, maintenance off.
- **Rate limits** saved a tweak ("2 minutes" became 120 seconds), restored
  all seven rules exactly, and refused "a while" in the client before the
  RPC had to. The payload that would have disabled every limit can't be
  produced by this client any more.
- **Support and privacy**: ticket pending (stored as `pending_us`),
  internal note with a real author, resolve with `resolved_at`, reopen
  clearing it, data request verified and completed with both timestamps,
  export logged.
- **People**: search and country filter, comp Premium granted and revoked
  (`has_premium` true, then false), suspend refused without a reason, then
  suspended and immediately reactivated, a second admin added from a real
  account, an unknown email refused with an explanation, and demoting the
  last owner refused. The temporary second admin was removed afterwards,
  so you're the only admin.
- **Reference and content**: a country rule marked checked (date restored
  afterwards), the vaccine catalogue refusing the same button honestly, a
  transition writing its review row, an announcement going draft →
  published, a feature flag set and cleared, a campaign drafted with a
  real segment and no approver, a restore test scheduled and moved (one
  row, not two), a past date refused.
- **A normal owner gets nothing.** As `uzair1@yopmail.com`, eleven admin
  tables and views returned zero rows and five admin RPCs — stats,
  maintenance, break-glass, rate limits, granting himself Premium — were
  all refused. He could see one row of `admin_users`: his own temporary
  inactive one, which the policy deliberately allows.

## Bugs fixed

`lib/supabase/repository.ts` was rewritten as the single translation layer
between the UI's words and the database's. Beyond the list in
`docs/admin-backend-gaps.md` in the pawcare repo, live data exposed more:
wrong stats keys throughout (`pets_created`, `reminders_sent`,
`active_pets`, `premium_users`), the funnel's real key names, break-glass
reading a flat payload when the RPC nests everything under `pet`, user
rows looking for `pet_count` and `created_at`, ticket `pending` versus
`pending_us`, data requests `rejected` versus `refused`, announcements
`live` versus `published`, campaign inserts missing `channel` and
`segment`, support notes missing their author, and product ids split on a
hyphen that store names also contain. Screens that returned hard-coded
emptiness now read the real thing: QR alerts, landed refunds, public-link
events, reminder deliveries and failures, templates, campaigns, consents,
household members, the permissions matrix (26 permissions), backup and
restore-test state, and waitlist by country.

Three buttons were claiming work nobody did, and they now say so instead.
Force sign-out and code resend need the service role in an Edge Function
that doesn't exist; the old code filed an audit row saying they happened.
Promo creation inserted into a table that isn't there. Both now explain
themselves, as do abuse resolution, stale-token cleanup and refund
approval.

In the pawcare repo, `0004_admin_mechanical.sql` is applied live (twice,
to prove it's rerun-safe), and I added `0005_admin_live_fixes.sql`, also
live and rerun-safe: the pet card always promised vet-visit and care-log
counts that `admin_pet_metadata` never carried, and consents had own-row
policies only, so the privacy screen could never have shown one. Both
fixes keep the original shape — permission-checked views, counts rather
than medical text.

`app/login/page.tsx` gained the email-code and authenticator-enrolment
flow described above, with matching interface and demo stubs. TypeScript,
ESLint and the production build are all green.

## Still yours, and still unproven

The decisions in the gaps doc are untouched and uninvented: whether
Refunds becomes purely read-only (the panel already behaves that way, but
the demo still draws Approve), what creates an abuse report and whether
anything may block automatically, what promo codes are for, what "stale"
means for a push token, and whether the vaccine catalogue gets a
checked-on date. Campaign sending — who approves, and whether the author
can — is in the same pile.

Two real gaps are worth knowing about. **Suspension doesn't suspend
anything yet**: `account_status` changes and the audit log records it, but
no RLS policy or app code checks it, so a suspended owner keeps full
access. That's a policy pass across the user tables, and I didn't want to
do it unreviewed overnight. And the mobile app still has no maintenance
gate, so the switch I proved tonight won't stop anyone until that screen
exists — it's the one piece you'd want working before the day you need it.

Also unproven: the email-code step of the login screen itself, since I
wasn't going to request a code while you slept (the enrolment and TOTP
halves ran live through the same methods, and Brevo delivery was proven
earlier in the night); anything visual; RevenueCat, PostHog and Sentry,
which aren't connected, so revenue, retention and crashes stay honestly
blank; and reminder delivery, because there are no devices and no
Firebase yet. Nothing was pushed — the admin changes, `0005`, and this doc
are all local.
