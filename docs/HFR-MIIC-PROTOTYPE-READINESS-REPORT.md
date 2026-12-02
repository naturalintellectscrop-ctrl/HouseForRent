# HFR — MIIC PROTOTYPE READINESS REPORT

**Prepared:** 2026-12-01 (Round 74) · **Operator:** Web takeover agent, session `web-72ba74ab`
**Scope:** final commission-policy update (20%), final roommate validation, demo-environment verification, production build, migration review, and demonstration plan for tomorrow's MIIC prototype presentation.

> **Update (Round 75, 2026-12-02):** the push to `origin/main` was **EXECUTED** with the owner-supplied token — production now deploys `3110264` (Vercel auto-deploy verified live). Post-deploy probes: `/`, `/properties`, `/login`, `/how-it-works` → 200; `/roommates` → 200 with the honest degraded message (production migration still unapplied — B-2); `/for-landlords` still renders the production rate row ("one month's rent") until the owner appends the 2000 bp version (B-3). §1, §2, §11, §12 and §13 below are updated where this round changes them. **The token transited chat — rotate it now (P0-3).**
>
> **Update (Round 76, 2026-12-02):** the sandbox demo environment was made fully reproducible. The old sandbox's `/tmp` wipe destroyed the rig dataset; it has been REBUILT from scratch through the real APIs by the new committed script `scripts/rebuild-demo-dataset.mjs` — **32/32 checks ALL PASS** on a fresh rig (accounts, officer, 2000 bp version via the real admin console API, Grace's offering post with 5 realistic photographs in `scripts/demo-assets/`, the seeking post, the report→resolve→remove moderation triangle with three decisions, and the enquiry thread with the owner's reply). All five journeys re-verified in the browser incl. mobile viewport. The documented 2-minute recovery (`restart-dev.sh`) had a real bug — its kill pattern never matched the dev server's actual process title (`next-server`), so the old server silently survived with stale in-memory rate-limit buckets while the new one died on the port; fixed with port-freshness aborts and an explicit `RESET_DEMO=1` data-wipe mode.
>
> **Update (Round 77, 2026-12-02, owner instruction):** the repository was consolidated to a **single branch, `main`** — the owner asked for "only the main branch". Before deletion it was verified in git that `feat/roommate` was **fully merged into `main`** (ancestor check); the two `chore/*` alternative lines (codebase cleanup, hardening follow-up) and the `backup-pre-rewrite` snapshot were owner-ordered removals of unmerged alternative work that the demo does not depend on — their tip commits are recorded in §1 for SHA-based recovery. Remote branches `chore/hfr-codebase-cleanup` and `chore/hfr-hardening-followup` were deleted from `origin`, leaving `origin/main` as the only branch on GitHub. Same round, owner UI instruction: **"Need a Roommate" became a green-outline transparent button beside "Create an account"** in the site header (desktop signed-out and signed-in states, mobile drawer CTA block; the plain nav link was replaced — footer and detail-page entry points unchanged), browser-verified at desktop and mobile widths incl. click-through to `/roommates` and a clean console.

Status vocabulary: **PASS / FAIL / BLOCKED / NOT IMPLEMENTED / NOT APPLICABLE**, plus the repo's standing **[Verified in source code] / [Verified by automated test] / [Verified in browser]** evidence labels. "An HTTP 200 is not proof of a journey" — every PASS below cites what was actually executed.

---

## 1. Current branch and commit

- **Branch:** `main` (local), working tree clean before this round's changes.
- **Baseline (start of this round):** `22bc9a5` — "Need a Roommate feature: end-to-end implementation + full role verification (Round 73)". Two commits were already ahead of `origin/main` (`ad93c96`): the handover-docs commit `4055771` and the roommate feature `22bc9a5`.
- **Round 74 commit:** one commit on `main` — *"Commission policy 20% + MIIC prototype readiness close-out (Round 74)"* — carrying the 12-file commission change set and this report.
- **Round 75 (2026-12-02): PUSH EXECUTED.** The owner supplied a fresh GitHub token; `main` was pushed as a clean fast-forward `ad93c96..3110264` (3 commits: `4055771`, `22bc9a5`, `3110264`) with the instructed identity `naturalintellectsltd@gmail.com` (token passed inline, never written to `.git/config`). Vercel auto-deployed `3110264`; live route probes verified the deployment (see §2 and §12). Pre-push secret scan of the full 3-commit diff found only sandbox-local placeholder connection strings — no secrets pushed. **The token transited chat — rotate it now (P0-3).**
- **Git identity:** repo-local `user.name = Natural Intellects Ltd`, `user.email = naturalintellectsltd@gmail.com` — exactly as instructed; the last commits and this round's commit are authored/committed with it.
- **Round 77 (2026-12-02): BRANCH CONSOLIDATION (owner instruction).** `main` is now the repository's only branch, local and remote. Pre-deletion verification: `git merge-base --is-ancestor feat/roommate main` → TRUE (the roommate work `22bc9a5` was already in `main`); the other three branches were unmerged alternative lines, removed at owner request. Removed tip commits, recorded for SHA-based recovery (`git fetch origin <sha>` while reachable, or from this report):
  - `feat/roommate` → tip `4055771` (fully merged into `main`, ancestor-verified; the feature commit `22bc9a5` itself sits directly on `main` — nothing lost)
  - `backup-pre-rewrite` → tip `1daf5bc` (pre-rewrite snapshot, superseded by `main`)
  - `chore/hfr-codebase-cleanup` → tip `92fa56c` (alternative cleanup line: shadcn/Tailwind removal + dependency prune — deliberately NOT applied to `main`, which keeps the scaffold intact for the Vercel production path)
  - `chore/hfr-hardening-followup` → tip `68a5473` (alternative hardening line: CI workflow, error boundaries, README, DRAFT session-hash migration — the demo-ready `main` line carries its own equivalents where needed; the DRAFT migration remains deliberately unapplied per §10 rails)
- **Round 77 header change (owner instruction):** the site header's "Need a roommate" plain nav link became a **"Need a Roommate" button beside "Create an account"** — transparent background, 1px solid brand-green border (`var(--accent)` #0d5c3c, hover deepens to #116a47 with a 10% tint fill; new `.btn-outline-green` in `globals.css`). Placed in the desktop actions for both session states (before `Create an account` when signed out; before `My account` when signed in) and in the mobile drawer CTA block directly above `Create an account` (signed-in mobile keeps a plain link row). Footer and roommate-detail-page links unchanged. **[Verified in browser]** desktop 1280px + mobile 390px, signed-out + signed-in (demo tenant), computed style confirmed `background rgba(0,0,0,0)` / `border rgb(13,92,60)` / green label, click-through lands on `/roommates`, console clean; ESLint clean.
- Preserved untouched: all prior work on `main`; no rebase, no history rewrite.

## 2. Confirmed working prototype URL

| Environment | URL | State | Stability |
|---|---|---|---|
| **Dev rig (this sandbox)** — carries the roommate feature + demo data | Preview Panel → port 3000 (the only user-visible route surface of the sandbox preview) | Full MIIC demo, all journeys verified today | **Ephemeral** — lives only while this sandbox session lives. Restorable in minutes via `scripts/restart-dev.sh` (rig data at `/tmp/hfr-approvals-rig/pgdata`), but NOT a public URL. |
| **Production** — https://houseforrentug.vercel.app | Stable Vercel URL — **deployed at `3110264`** (Round 75 push, 2026-12-02, deploy verified live) | Roommate code live; public `/roommates` → 200 with the honest degraded message until the production migration is applied (B-2); `/` `/properties` `/login` `/how-it-works` all verified 200 post-deploy; `/for-landlords` renders the production rate row ("one month's rent", B-3) | Stable URL; roommate data surfaces activate after the owner applies the migration (§10 rails) and appends the 2000 bp version. |

**Honest statement, as required by the brief (updated Round 75):** the push has now happened — production serves `3110264`, and the predicted worst case (500s on public nav) did **not** occur: the public discovery page degrades to an honest "could not be loaded" state and the platform chrome degrades its badges, by design. **One owner-authorized step remains before production can host the full demo: apply the additive migration** (§10 rails — it needs production credentials, verified absent in this sandbox). Until then, the fully-featured demo environment is this sandbox's Preview Panel (§13 covers both paths).

## 3. Demo accounts and setup instructions

Full details in the **git-ignored** `.env.demo-handover.md` (never committed). Password for all demo accounts on the dev rig: `MiicDemo!2026` (reset 2026-12-01 through the app's own bcrypt verifier; logins verified 200 via the real API).

| Role | Name | Login (phone) | Demo role |
|---|---|---|---|
| Tenant — room poster | Grace Achieng | `+256700100210` | Creates the offering-room post, manages photos, replies to enquiries |
| Tenant — interested party | Daniel Okello | `+256700100211` | Discovers the post, expresses interest, reads the reply, reports a post |
| Landlord | Sarah Nabukenya | `+256700100001` | Property/listing/agreement journey |
| Platform owner (admin) | Roommate Suite Admin | `+256700100030` | Roommate moderation, reports, commission rate config, audit trail |
| Field operations officer | Roommate Suite Officer | `+256700100031` | Viewing dispatch / field report |

Setup: `bash scripts/restart-dev.sh` → wait for "HTTP 200" → sign in at `/login`. The rig carries: Grace's published offering post (5 realistic photographs, 1 enquiry thread with reply), one published seeking post, one removed post with a resolved report, and a 3-decision moderation trail. Demo commission rate: 2000 bp (appended through the real admin console API). Demo data contains **no real users' private information** — all accounts/phones are rig fixtures; enquiries expose display names only (asserted by the automated suite).

**Full reproducibility (Round 76, proven 32/32 today):** the exact dataset above can be rebuilt from scratch on a wiped rig:

```bash
RESET_DEMO=1 bash scripts/restart-dev.sh                     # fresh rig, fresh app
OWNER_PASSWORD='MiicDemo!2026' OWNER_NAME='Roommate Suite Admin' OWNER_PHONE='+256700100030' \
  DATABASE_URL='postgresql://dev:dev@127.0.0.1:5522/postgres?pgbouncer=true&connection_limit=1&pool_timeout=60' \
  bun scripts/provision-platform-owner.mjs
bun scripts/rebuild-demo-dataset.mjs                         # 32/32 ALL PASS
```

The rebuild walks the REAL APIs only (register → post → 5 photos from `scripts/demo-assets/` → submit → admin decisions → report → interest → reply), so the rebuilt state is indistinguishable from one built by hand. Known reproduction gap narrowed (honest): `scripts/seed-demo.mjs` remains broken as documented; `scripts/rebuild-demo-dataset.mjs` is the working one-path rebuild.

## 4. Roommate workflow results (final validation, both post types)

The mandated 12-step workflow, executed today (browser + real API + isolated-rig suite):

| # | Action | Result | Evidence |
|---|---|---|---|
| 1 | Create an offering-room post (Type 1) | **PASS** | Round-73 browser run (Grace, concept-labelled form → preview → draft); suite `scripts/roommate-journey-tests.mjs` creation + refusal cases |
| 2 | Upload five photographs (in-and-out) | **PASS** | Today: 5 realistic photos uploaded through the REAL owner pipeline as Grace (5× HTTP 201: bedroom, living room, kitchen, bathroom, exterior — inside AND outside per the concept); public detail shows the 5-photo gallery [Verified in browser]; the 422 five-photo submission gate and 415 magic-byte refusal proven in the suite |
| 3 | Submit the post | **PASS** | Round-73 browser run; suite state-machine cases (draft → pending_review) |
| 4 | Review as administrator | **PASS** | Round-73 browser run (queue, photos/facts visible, badge counts correct); platform center renders today with queue + decision trail [Verified in browser] |
| 5 | Approve it | **PASS** | Round-73 browser run ("Decision recorded — published"); trail shows the published decision today |
| 6 | Confirm public discovery | **PASS** | `/roommates` lists the post today with cover photo, badges, facts [Verified in browser]; filters + type tabs exercised |
| 7 | Express interest as another user | **PASS** | Round-73 browser run (Daniel); privacy-honest panel ("Your phone number stays private…"); duplicate-interest 409 + withdraw/re-open proven in suite |
| 8 | Receive and reply as the owner | **PASS** | Grace's hub shows Daniel's enquiry with "Reply or close" [Verified in browser]; reply action proven Round 73 + suite |
| 9 | Read the response as the interested user | **PASS** | Today: Daniel's panel shows "Interest sent — waiting for the owner", his message, and "The owner replied" with Grace's reply text [Verified in browser] |
| 10 | Close the post and verify status | **PASS** | Suite lifecycle cases (close requires owner, state → closed, public de-listing, media de-publication proven); Round 73 browser-verified close controls |
| 11 | Reject / remove a separate post as administrator | **PASS** | Real rig data: second offering post was REMOVED with the required note ("Confirmed with the area officer: the room was already let"), visible in today's admin trail; suite covers reject (edit+resubmit path) and remove with note gates |
| 12 | Reporting and permissions | **PASS** | Today's admin page shows Daniel's resolved report row (reason "already rented", resolution "actioned"); suite proves ownership cross-role 403s (edit/close/delete/photos/interest), strangers get 404, note-required moderation, reports lifecycle |

**Seeking-room post type (Type 2) validated independently:** the published seeking post ("Looking for a room to share", Bukoto, budget ≤ UGX 350,000, female preferred) renders with an honest "No photographs on this post" state, distinct fields (budget, preferred area, move-in), and its own creation flow — proven in the Round-73 suite and browser runs. **PASS.**

Automated proof: `scripts/roommate-journey-tests.mjs` **114/114 ALL PASS** (re-run today on the final schema), covering creation refusals, the photo gates, ownership boundaries, state machines, moderation triangle, interest lifecycle, media de-publication on edit/close, byte cleanup on delete, reports, 12 audit families, DB persistence, and privacy assertions.

## 5. Tenant verification results

| Journey | Result | Evidence |
|---|---|---|
| Register / sign in / sign out / session | **PASS** | Real-API logins today (Daniel, Grace → 200); registration paths exercised daily by every suite |
| Profile & account hub | **PASS** | `/account` renders; roommate hub integrated in portal sidebar [Verified in browser] |
| Browse / search / filter (homes + roommates) | **PASS** | `/roommates` filters (area, room type, tabs, sort) + properties feed exercised [Verified in browser]; suite filter cases |
| Listing & roommate detail pages | **PASS** | Both rendered today, mobile + desktop [Verified in browser] |
| Express interest / enquiries ledger / withdraw | **PASS** | Daniel's thread + withdraw control [Verified in browser]; suite lifecycle |
| Reply reading + status badges | **PASS** | "The owner replied" badge [Verified in browser] |
| Report a suspicious post | **PASS** | Report control present; report lifecycle + resolution proven in suite + real rig row |
| Manage own posts & enquiries; cross-owner 403s | **PASS** | Grace's hub; suite ownership cases |
| Viewing requests & status (core tenancy) | **PASS** | Standing regression: authz 67/67 (viewing/dispatch paths) re-run today on the final schema |
| Deal journey, agreements, payment records visibility (core tenancy) | **PASS** | Finance suite 176/176 executes the full tenant deal pipeline (viewing → deal → fund → move-in → settle → deposit) through real HTTP |
| Saved listings | **PASS (standing)** | Production preflight shows the feature live; unmodified this round |
| Notifications channel | **NOT IMPLEMENTED** (by design — no email/SMS channel exists; enquiry threads are the communication surface; honestly documented since Round 70) |
| Access restrictions (unauthenticated, cross-role) | **PASS** | Authz suite role matrix; roommate routes 404 strangers, 403 non-owners |

## 6. Landlord verification results

| Journey | Result | Evidence |
|---|---|---|
| Register / sign in / sign out | **PASS** | Real-API login today (Sarah → 200) |
| Property & listing creation, photos, submission | **PASS (standing)** | Finance suite creates listings with real photo uploads through the real pipeline, 14× per run |
| Approvals & publication state | **PASS (standing)** | Publish gate (field-verified photography) exercised every finance-suite deal; platform approvals queue live (badge "2" today) |
| Agreement with commission snapshot | **PASS** | Agreements snapshot the in-force rate version; suite proves 2000 bp snapshots and version distinction |
| Deal actions (sign, fund, move-in verify, settlement) | **PASS** | Finance suite 176/176 — landlord settlement = advance − 20% commission, deposit untouched |
| Earnings view / commission display | **PASS** | `/for-landlords` renders "20% of one month's rent" live from the version table [Verified in browser]; portal surfaces read the same config |
| Viewing coordination & field reports | **PASS (standing)** | Officer dispatch + field-report chain exercised 14× per finance-suite run |
| Roommate surfaces available to landlords | **PASS** | `requireRole(['tenant','lister'])` — landlords may post both types (documented capability; the demo uses tenants) |
| Access restrictions | **PASS** | Landlord cannot settle/refund/earn-commission (403s proven in finance suite); cannot act on others' listings |

## 7. Administrator verification results

| Journey | Result | Evidence |
|---|---|---|
| Sign in & platform center | **PASS** | Admin login 200; `/platform` renders [Verified in browser] |
| **Roommate moderation: queue / approve / reject / remove with required notes** | **PASS** | Suite moderation triangle (note gates, wrong-state 409s); real rig trail: 2 published + 1 removed decision [Verified in browser] |
| **Roommate reports processing** | **PASS** | Resolved report row visible today; suite reports lifecycle |
| User management & staff provisioning | **PASS (standing)** | Authz suite (officer provisioning, role boundaries); Settings roster unchanged |
| Listing moderation, KYC review | **PASS (standing)** | KYC suite 80/80 re-run today on the final schema |
| Viewing & deal oversight | **PASS (standing)** | Finance suite admin actions (settle, refunds, reversals, provider fees) |
| **Commission configuration (append-only, effective-dated)** | **PASS** | Today: admin appended 2000 bp via `/ops/config` (201) → public rate + `/for-landlords` updated; scenario 21 proves newest-version resolution + history retention |
| Payment records & financial visibility | **PASS** | `/ops/finance` + overview exercised by suite (states, duplicates, statements) |
| Audit trail (incl. roommate events) | **PASS** | Suite asserts 15 roommate audit event families with real row counts; `/platform` audit page standing |
| Admin actions persist & reflect in the correct UI | **PASS** | Moderation decisions change public state (suite + browser); rate version changes propagate to public display (today) |
| Access restrictions | **PASS** | Admin-only routes refuse officer/tenant/landlord (authz suite 67/67) |

## 8. Field officer results

- Officer journeys (dispatch queue, assigned viewings, field reports, evidence, no-show discipline): **PASS (standing)** — authz suite 67/67 re-run today on the final schema; officer is a working actor in every finance-suite deal.
- Roommate-specific officer powers: **NOT APPLICABLE by design** — officers have no roommate moderation role (admin-only), matching the permission matrix; roommate routes are admin/owner-only (proven by suite role checks).

## 9. Production build result

**PASS — previously BLOCKED, now resolved.** `bun run build` executed against the current implementation: exit 0, "Compiled successfully in 29.4s", 87 routes generated, standalone output assembled (static copy steps completed). Route table includes `/roommates`, `/roommates/[id]`, `/platform/roommates`. The benign `file:` DATABASE_URL log line during static generation is the pre-existing `.env` template artifact; all database-backed routes are dynamic (ƒ) and were never prerendered. Substitutes already green this round: `tsc` 0 errors, ESLint 0 errors.

## 10. Migration review result

- **Migration:** `prisma/migrations/20261112120000_roommate_posts/migration.sql` (DRAFT, committed UNAPPLIED, owner-review header with exact apply rails).
- **Isolated-database verification (executed today):** PGlite built from the PRE-roommate schema (git `4055771`) → migration applied **verbatim** in a single exec → resulting full public column shape (**464 columns**), all roommate enums, tables and indexes **identical** to the current `prisma/schema.prisma` model DDL. Purely additive; no existing table, column, index or constraint touched. ALL CHECKS PASSED.
- **Consistency with the application:** the app code runs against this schema daily (all suites regenerate the schema from this model).
- **Environment variables / external services required:** `DATABASE_URL` (PostgreSQL), `MEDIA_STORAGE`/bucket config (or local media root), `NYLONPAY_WEBHOOK_SECRET`; none changed by this round.
- **NOT applied to production — deliberate.** Apply order for the demo-ready production deployment: (1) fresh export → (2) `apply-migration.mjs` with `ALLOW_PROD_MIGRATION=yes` through the §2a rails → (3) read-only verify → (4) push `main`. Requires explicit owner authorization (no production credentials exist in this sandbox).

## 11. Known limitations

1. **Production now runs `3110264` (Round 75 push, deploy verified live)** — the roommate CODE is live, but the production migration `20261112120000` is still unapplied, so roommate data surfaces stay degraded on production (public `/roommates`: honest "could not be loaded" message, verified by probe; signed-in portal roommate pages and direct post-detail URLs error until migration). Production's `commission_rate_version` still holds the pre-policy 10000 bp row — verified live post-deploy (`/for-landlords` renders "one month's rent"); new deals there would sign at 10000 bp until the owner appends a 2000 bp version via `/ops/config` (append-only; historical row untouched). **These two owner actions (§12 B-2, B-3) are the remaining production steps before any real deal or a production-based demo.**
2. The commission policy's **formal effective date** was not provided — documented as pending confirmation everywhere (bootstrap stamps its own creation moment rather than backdating).
3. One-command demo seeding: `scripts/seed-demo.mjs` remains broken (pre-existing); **superseded in practice by `scripts/rebuild-demo-dataset.mjs` (Round 76, 32/32 ALL PASS through real APIs)** — the dataset is now reproducible from a wiped rig in one path.
4. Live payments/payouts: unchanged and still gated — sandbox/mock PSP only; payout dispatch intentionally unwired; **no claim is made that live payment flows have been exercised at the 20% rate** — the rate is config and the money rails are proven in mock rehearsal only.
5. Historical documents: `FINANCIAL_AUDIT.md` and older worklog rounds keep their original "10%"/"800,000" wording as point-in-time history, reconciled by a dated supersession note (not rewritten).
6. The durable rate-limit table and KYC migrations remain unapplied DRAFTs on production (pre-existing, owner-gated, fail-open/verified-degraded respectively).
7. The off-host backup copy remains an owner action (P0-1, unchanged).

## 12. Blockers that could affect tomorrow's demonstration

| # | Blocker | Impact | Path forward (owner action) |
|---|---|---|---|
| B-1 | **RESOLVED (Round 75, 2026-12-02).** Owner supplied a fresh token; fast-forward push `ad93c96..3110264` executed with the instructed identity; Vercel auto-deploy verified live by route probes | Production now serves the roommate code (observed behavior under B-2) | **Rotate the chat-supplied token now (P0-3) — it transited chat, again.** |
| B-2 | **Production migration `20261112120000` unapplied** — the push landed first (owner instruction, Round 75) | **Observed post-deploy (better than the predicted 500s):** `/roommates` → 200 with the honest "could not be loaded" empty state (graceful catch); platform nav badges degrade to plain labels (try/catch → null); `/`, `/properties`, `/login`, `/how-it-works`, `/for-landlords` all 200. Remaining rough edges until migration: signed-in portal roommate pages and direct post-detail URLs error | **Now the single remaining production step:** apply through the documented rails (§10; isolated-DB-verified, purely additive). Needs explicit authorization + production credentials (verified absent in this sandbox this round). Until applied, demo from the sandbox rig (fully verified) |
| B-3 | **Production commission version row** (verified live post-deploy: `/for-landlords` renders "one month's rent") | New real deals on production would sign at the pre-policy 10000 bp | Append 2000 bp via the admin console (`/ops/config`) before the first signed deal — two-minute admin action, proven today on the rig. |
| B-4 | Sandbox preview is ephemeral | If the demo must run from this sandbox, the session must stay alive | Prefer the production path (B-2/B-3); fallback is this sandbox's Preview Panel — and since Round 76 a wiped sandbox is fully restorable: `RESET_DEMO=1 bash scripts/restart-dev.sh` → provision → `scripts/rebuild-demo-dataset.mjs` (32/32) ≈ 3 minutes. `restart-dev.sh`'s stale-server kill bug is fixed (Round 76). |

Nothing else observed today blocks the presentation: all five MIIC journeys, both post types, moderation, reports, and the 20% commission display are working and re-verified. On production, only B-2/B-3 remain — and B-1's resolution (Round 75) means the deployed code is the verified Round-74 build (production build exit 0, 87 routes).

## 13. Recommended demonstration sequence

1. **(Before the room is open — owner-authorized ops)** ~~Apply the roommate migration via the rails; push `main`; confirm Vercel build~~ — **push DONE (Round 75), Vercel build confirmed live.** Remaining: apply the roommate migration via the rails, then append the 2000 bp version via the admin console; spot-check `/roommates` (posts should now appear) and `/for-landlords` ("20% of one month's rent"). If ops cannot be completed in time, demo from this sandbox's Preview Panel instead — it is fully verified.
2. **Open on `/` (homepage)** — positioning: verified homes, one commission on success.
3. **"Need a roommate" discovery (`/roommates`)** — show both post types, filters, honest empty states; emphasize "every post is reviewed by our team before it appears publicly".
4. **Open Grace's post** — walk the concept facts: occupant pays vs roommate contribution, bedrooms, other rooms & shared facilities, gender + age preferences, utilities, deposit, 5 in-and-out photographs (gallery), comment/house rules, and the honest landlord-permission line ("their statement, not a platform check").
5. **Sign in as Daniel → express interest** — show the privacy promise (phone stays private), send the enquiry.
6. **Sign in as Grace → portal → Roommate** — show "Enquiries on my posts", reply to Daniel; show the photo manager and lifecycle controls.
7. **Back as Daniel** — show "The owner replied" and the thread; point out withdraw/report.
8. **Platform center as admin → Roommate review** — moderation queue, the decision trail (published ×2, removed with note), the resolved report row; then Settings → commission config to show the effective-dated 20% version (append-only history).
9. **Close on `/for-landlords`** — the business model slide made real: "One payment, once, on success — 20% of one month's rent", rate fixed against the signed agreement, deposits never commissioned, no renewal commission.
10. **If asked about money safety:** the finance suite story — snapshots frozen at signing, escrow split custody, once-per-deal commission, approved-category reversals, ledger reconciliation; all money tables on production still at zero rows (honest prototype state).

---

## Appendix A — Commission change report (10% → 20%)

**Policy recorded (owner instruction, 2026-12):** HFR charges the landlord a one-time commission of **20% of eligible initial rent**; deposit excluded; ordinary renewals attract no commission; PSP fees remain HFR operating expenses; recognition/confirmation/refunds/reversals/payouts follow the existing financial safeguards. Verification example holds by the proven formula: rent UGX 500,000 → commission UGX 100,000 → landlord entitlement UGX 400,000 (integer path `500000 × 2000 / 10000 = 100000`, same tested function proven at rig values: 800,000 → 160,000 → 1,440,000 for two months' advance).

### A1. What was authoritative before editing

- The rate lives ONLY in the append-only `CommissionRateVersion` table (`rate_bp_of_month`, integer bp of one month's rent). `computeCommission = monthlyRentSnapshot × bp / 10000` (truncating integer math, `src/server/domain.ts`).
- Deployed bootstrap default was **10000 bp = one full month's rent** (`src/server/listings.ts`); production holds exactly 1 rate-version row (the 10000 bp bootstrap; verified in the 2026-11-11 preflight). Round 70 flagged this as P0-2 (policy wording said 10%, code said 100% of one month).
- Public figures are **fetched, not typed** — `/for-landlords`, agreement previews and the platform system page render the live table value, so no hardcoded copy change was needed on surfaces.
- Historical transactions are structurally immune: deals freeze `commissionRateBpSnapshot` at signing; commission is recognised once, inside the confirmed-payment transaction (one-way funding transition + `CommissionAlreadyRecognisedError` + recognised>0 guard on the legacy path); no renewal path exists anywhere in code.

### A2. Every file changed (12) and why

| File | Change | Reason |
|---|---|---|
| `src/server/listings.ts` | Bootstrap default 10000 → **2000 bp**; comment records the 2026-12 owner instruction and honest effective-date handling (stamped at creation, not backdated) | The SSOT for fresh environments |
| `src/app/(site)/for-landlords/page.tsx` | `describeRate` comment updated; **10000 branch retained deliberately** | Pre-policy agreement snapshots must still display honestly ("one month's rent"); 2000 renders as "20% of one month's rent" |
| `src/app/ops/config/version-forms.tsx` | Placeholder 10000 → 2000; hint leads with "2000 = 20% … (the current policy rate); 10000 = one full month's rent" | Admin console guidance |
| `scripts/finance-pipeline-tests.mjs` | All commission literals recomputed for 2000 bp; mislabelled "10%" comments corrected; **NEW scenario 21** (9 checks) — version distinction, snapshot integrity, never-recognised-twice; per-client simulated IPs for the suite's 32 sign-ins | Tests must assert the policy, not the accident |
| `scripts/seed-demo.mjs` | `rateBp: 3000` → **`rateBpOfMonth: 2000`** | Stale 30% value AND wrong field name (contributed to the known seed breakage) |
| `scripts/purge-production-demo-data.mjs` | Empty-table fallback 10000 → 2000 (display + rebuild); rows-preserving path untouched | Reporting fallback must match policy; existing rate rows still carried over verbatim (history never rewritten) |
| `scripts/recovery-drill.mjs` | Synthetic DRILL rate row 10000 → 2000 | Fixture alignment; no drill amount derives from it |
| `docs/FINANCIAL_ARCHITECTURE.md` | §2 concept 4: "10%" → "**20%** of one month's rent (owner policy 2026-12; in-force rate lives in the version table)" | Forward-looking spec |
| `docs/PRODUCT_OVERVIEW.md` | §10 revenue model: 20%; P0 discrepancy callout replaced with a **Resolved (2026-12)** note incl. the remaining production row-append step | Business-model description |
| `docs/DEVELOPER_ONBOARDING.md` | Commissions bullet + gotcha line: policy 2000 bp; production row caveat; "never quote a rate without checking the version table" | Onboarding accuracy |
| `docs/RELEASE_READINESS.md` | §4 rule row → 20%; **P0-2 marked RESOLVED by owner instruction**, remaining acceptance = production 2000 bp row + formal effective date | Release blocker register |
| `docs/FINANCIAL_AUDIT.md` | Dated supersession note added at top; point-in-time findings preserved verbatim | Historical audit integrity |

### A3. Tests updated/added and results

- Finance pipeline suite: 166 → **176 checks, ALL PASS** (run twice after fixes). Covers: correct 20% calculation (160,000 on 800,000), rent/deposit separation (160,000 ≠ 20% of the 4.8m upfront), landlord entitlement (advance − commission = 1,440,000; + released deduction = 1,940,000), no duplicate commission (`earn-commission` on settled → 409), refund before settlement (tenant gets held rent 1,440,000; commission retained by default; approved-category reversal pays the tenant), provider reversal (exact reversing postings, commission to zero), six-month deal (4,640,000 released; 160,000 not 960,000), **scenario 21**: new version supersession (2500 bp deal → 200,000), historical integrity (2000 bp deal NOT re-priced), append-only version history.
- Regression on the final schema: roommate 114/114, authz 67/67, KYC 80/80, deal-uniqueness 18/18, image ALL PASS, tsc 0, ESLint 0.

### A4. Remaining "10%" / "10000" references and why they remain

- `docs/FINANCIAL_AUDIT.md` body + old worklog rounds: **historical records**, preserved by design with a dated supersession note.
- `for-landlords` `describeRate` 10000 branch + hint mention of 10000: **needed to label pre-policy snapshots honestly**.
- `docs/RELEASE_READINESS.md` P0-2 row: kept visible as the register of the remaining production action.
- No hardcoded 10%/10000 remains in any calculation, constant default, or forward-looking business copy. **[Verified by repo-wide search this round]**

### A5. Historical / production considerations requiring approval

1. **No historical transaction was altered or recalculated** — none exist on production (all money tables 0 rows, verified 2026-11-11); snapshot architecture protects any future history; proven by test today.
2. **Production 2000 bp version row** — append via `/ops/config` before the first signed deal (owner/admin action; append-only; historical row untouched).
3. **Formal effective date of the 20% policy** — not provided; documented as pending confirmation (bootstrap uses creation time; `/ops/config` versions stamp `now()` at creation).
4. **Live payments/payouts at the new rate are NOT claimed** — the rate is configuration; the live PSP loop remains gated exactly as before (payouts unwired, custody flag off). Nothing in this round activated any financial operation.
