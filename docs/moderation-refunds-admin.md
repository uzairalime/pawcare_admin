# Moderation & refunds in the panel

Built 20 Dec 2026 against migrations 0007–0012 and
`pawcare/docs/moderation-refunds-contract.md`. Nothing is applied live yet,
so demo mode carries sample data for every screen and the Supabase
implementation reads the documented views and RPCs exactly.

## Where things live

- **Users → an account**: the five states with scope, duration and a
  keeps/loses preview, plus scheduled deletion behind an impact preview.
  The old Suspend/Reactivate button is gone, because 0007 dropped the
  three-argument `admin_set_account_status` it called.
- **Trust & Safety**: safety queue, appeals, scheduled deletions, and the
  public doors that were already there. Each tab loads on its own, so a
  moderation view that isn't live yet can't take the rate limits with it.
- **Subscriptions → Refunds**: direct requests with their legal clocks,
  the ledger, reconciliation, and a summary that never mixes currencies.
  No refund button, no Approve/Decline.
- **Content & Contact**: the `moderation` config object, in the same
  draft-and-publish flow as everything else.

## The two boxes

State changes and deletions ask for the internal note and the user-facing
facts separately, and both boxes say who reads them. Since 0012 both of
them travel: the facts go as `p_user_facing_facts`, SQL merges them into
the `queue_email` payload, and the template adapter prefers them over its
generic floor for the reason code. The warning that used to hand the words
back is gone, and the result now says the facts are queued with the notice
because SQL said so, not because the call happened to succeed.

The facts live in the outbox payload and nowhere else — not the internal
note column, not the audit row, which records only whether facts went. A
deletion's facts reach the subject alone; the transfer offers and
household notices queued in the same transaction don't carry them, and the
result screen says that out loud so an admin doesn't wonder what the family
read. Appeals didn't need a second box, since `p_reasons` was already the
words the person reads.

The form's floor moved from 10 characters to 20, which is what the email
templates require. Accepting 12 would have queued mail that can't send,
and the admin would have found out from a failed outbox row. SQL enforces
the same bounds (20–2,000, refusing rather than truncating), and demo mode
reads them from `lib/moderation.ts` so it can't accept what live mode
bounces. Empty stays honest: the standard wording still sends.

## Sessions

`admin-revoke-sessions` landed during this build, so the panel calls the
real thing. It fires after secured, suspended and terminated alike — the
RPC's `requires_session_revoke` is only true for secured, where revocation
is the point, but the other two want devices signed out too — and also
after an appeal reduction that lands on suspended and after a scheduled
deletion disables an account.

A failure doesn't undo the state change, and the result doesn't pretend it
did: writes already stopped, devices weren't signed out, here's the retry.
Revoking twice revokes zero, so the retry is always safe. The response's
own honesty carries through to the screen — refresh dies at once, an access
token issued earlier can still read until it expires.

## Rules the screen won't draw around

- A `link_message` case never offers deletion, or any enforcement. The
  attached account is usually the victim, `can_delete_subject` is false,
  and SQL raises PC015 if anything tries anyway.
- System signals don't offer enforcement either. A tripwire is a reason to
  look; the account screen is there once a person has.
- Closing a case needs an outcome, and "I looked, it's fine" and "I've
  acted" are separate choices.
- A reduced appeal only offers genuinely lesser states, and shortening a
  suspension needs an earlier date than the current one.
- Deletion is scheduled everywhere. There's no instant delete in the
  panel because there isn't one in the database.

## Known gaps in the surface

- **Transfer choices don't decide admin deletions.** 0009 runs the family
  offer whenever family exists for admin and termination deletions,
  whatever the panel records. The form says so rather than implying the
  choice bites. If an admin should ever be able to suppress an offer,
  that's a database decision first.
- **Assignees are limited by who you can read.** `admin_users` is settings
  information, so an admin without `admins.manage` or `audit.read` sees
  only themselves. "Assign to me" still works.
- **No per-customer notice endpoint**, so the refunds view reads
  `admin_notice_log` and filters by person. Fine at launch volumes, worth
  a filter when the log grows.
- **Config durations come from `moderation_config()`**, falling back to
  the contract defaults with a visible note when 0007 isn't reachable.
