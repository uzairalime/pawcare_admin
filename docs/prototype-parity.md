# Prototype parity — PawCare admin

Every section, tab and modal from the prototype inventory, mapped to the real
Next.js app. "Same" means the same layout, copy intent and behaviour, wired
through the repository/cache architecture (load once, invalidate on
mutation / range change / Refresh). Honest-data rules win where the prototype
invented numbers: the layout stays identical, but live mode never fabricates
revenue, behaviour analytics or crashes.

| Prototype section | Route / component | Status |
|---|---|---|
| Grouped pill nav, topbar, Refresh | `components/shell.tsx` | Same; demo chip instead of "Prototype" pill |
| Date bar: Today, 7, 30 (default), 90, This month, Monthly · 12 mo, Yearly · this year, All time, Custom… | `lib/range.tsx`, `RangeBar` | Same labels; Custom has Apply + red validation (missing / reversed); applies-to note under the bar |
| Toasts, dark bottom-right, ~4s | `toast()` / `ToastHost` in `components/ui.tsx` | Same; wired to mutations across the panel |
| Modals | `Modal` in `components/ui.tsx` | Grant, trial, break-glass, suspend, promo, maintenance, invite, campaign |
| Overview headline cards | `/` | Registered (cumulative +N), Active pets (dogs/cats), Premium (+N, % of users), Revenue in range |
| Active users chart | `/` `LineBars` | SVG line with signup bars behind; Daily/Weekly/Monthly toggle re-buckets without refetching |
| Needs attention, activation funnel, where users are | `/` | Same; funnel % is of the previous step; donut UK/Ireland/elsewhere + waitlist line |
| Users directory | `/users` | Privacy-by-design notice, Households / Shared pets / Active devices (iOS·Android) / Stale push tokens, audited Export CSV, filters, Households & Devices tabs |
| User drawer (460px) | `/users/[id]` | Route equivalent — see can't-match list. Account key/values, pet cards, subscription, data requests, household, devices, consents, support notes, tickets |
| User footer actions | `/users/[id]` | Grant Premium modal (1/3/12/Lifetime + reason), Extend trial, Suspend/Reactivate modal, force sign-out, resend code |
| Pet tabs | `/users/[id]` `PetDetail` | Profile (gradient photo tiles when unlocked, lockbox when locked, gotcha, colour, weight), Health, Activity (recent logs, travel/QR/sitter), Support |
| Break-glass | `BreakGlassButton` | 30 minutes, reason ≥8 chars, optional ticket, owner-notified copy, red Unlock; schema allows ≤4h |
| Analytics tabs | `/analytics` | Event stream (type filter, consent-aware Time/Event/User/Detail/Platform, dated demo events), Feature usage (12), Funnel, Retention cohorts; event dictionary kept under the stream |
| Build-vs-buy notice | `/analytics` | Same: buy PostHog EU, and it isn't connected |
| Support queue | `/support` | Start / Resolve / Reopen plus status, priority, internal notes |
| Waitlist | `/support` | Search + country filter + audited CSV |
| QR lost-pet alerts | `/support`, `/trust` `QrAlertsCard` | Bruno / Poppy / Duke in demo; finders never see the owner's phone |
| Messaging hard split | `/messaging` | Red notice + separate lanes; reminder delivery, Clean tokens, quiet hours 22:00–07:00 |
| Campaigns | `/messaging` | Table + New campaign modal (name, opt-in audience, starts as Draft) |
| Plan cards | `/subscriptions` Overview | Free £0 / Premium £4.99 or £29.99 / Lifetime £79.99, checks, € Ireland |
| Entitlements matrix | `/subscriptions` Store products | 11 rows |
| Offer configuration | `/subscriptions` | Trial 14, free limit 2, headline + sub-copy, show-lifetime / annual-best-value switches, save + audit |
| Store price sync | `/subscriptions` | Sync table, read-only prices, Check sync with an honest result |
| Promos | `/subscriptions` | New promo modal, pause/resume |
| Subscribers & billing issues | `/subscriptions` | Search, status and store filters; retrying payments on Overview |
| Refund requests | `/subscriptions` | Approve/decline; records never deleted |
| Price-change checklist | `/subscriptions` Price changes | Toggle steps with progress, webhook replay alongside |
| Phone live preview | `/content` `PhonePreview` | 230px phone, orange banner, Help & contact, updates on every keystroke |
| Announcement editor | `/content` | Create/edit, countries, window, draft/scheduled/live |
| App control | `/content` App control tab | Maintenance confirm modal, min version, force below, flags |
| Publish / discard, version history | `/content` | Draft, discard, diff, publish, rollback as a new version |
| Reference tabs | `/reference` | Country & travel rules / Vaccine catalogue / Symptom guides; Mark checked; Approve & publish; Send for vet review; named vet required |
| Privacy queue | `/privacy` | Days left, Verify & start, Complete (evidence required), break-glass log from the audit trail, retention, sub-processors, ICO clock |
| Trust | `/trust` | Editable rate limits + Save, abuse reports with Resolve, lost-pet alerts, blocks, anomalies |
| Operations | `/operations` | Jobs, webhooks with replay, backups + Schedule restore test, crashes card, lilac version bars, usage, integrations |
| Settings | `/settings` | Admin team + Invite modal, permission matrix, flags, security, audit log + Export CSV |

## What can't match exactly, and why

1. **The 460px user drawer is a route (`/users/[id]`)**, and a pet doesn't
   "replace the drawer" — it opens on the same page with the same four tabs.
   A route is linkable, bookmarkable and survives a reload, which matters
   when support pastes a link to a colleague. All content is present.
2. **Live revenue shows "—".** RevenueCat owns revenue and isn't connected,
   so live mode returns `null` rather than estimating from subscriber counts.
   Demo mode shows labelled sample revenue that recomputes with the range,
   with the not-connected explanation on the same page.
3. **PostHog EU and Sentry EU are empty states, not invented data.** The
   event stream is demo-only and labelled; hatched funnel steps stay gaps;
   the crashes card keeps the prototype's shape without fake stack traces.
4. **Store prices are read-only.** Apple and Google own them; there is no
   price write path in the schema, so the panel controls the offering and
   offers a price-change checklist instead of an edit field.
5. **Some live Supabase methods have no table yet** (refund requests, abuse
   reports, QR alerts, campaigns in places). They return honest empties or a
   plain-English error naming where the work happens today, rather than
   pretending to save. Demo mode exercises the full UI.
6. **Break-glass photos are gradient tiles**, not real images — demo data has
   no real pet photos, and live photos arrive through signed storage URLs
   that don't exist until the Supabase project does.
7. **Analytics retention is database-activity based.** True session retention
   belongs to PostHog once connected; the page says so.
8. **Campaigns have no send button.** The approval workflow has to exist
   before the button does, so drafts and audiences are real and sending
   isn't faked.
9. **Maintenance / offer / rate-limit writes in live mode call RPCs**
   (`admin_set_maintenance`, `admin_save_offer_config`,
   `admin_save_rate_limits`) that still need adding to the schema when the
   project is created. Demo mode persists them in memory and audits them.

## Data behaviour

Demo data is dated and derived, so changing the range genuinely recomputes
KPIs, funnels, charts and the event stream. Mutations change in-memory state,
append to the audit log and invalidate only the affected cache keys. Nothing
persists across a reload, and no real person or pet appears anywhere.
