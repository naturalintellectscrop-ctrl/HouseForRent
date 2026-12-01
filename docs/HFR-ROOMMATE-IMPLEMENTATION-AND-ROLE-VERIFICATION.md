# HFR Roommate Implementation and Role Verification Report

**Feature:** Need a Roommate
**Repository:** naturalintellectscrop-ctrl/HouseForRent (sandbox working copy `/home/z/my-project`)
**Branch:** `feat/roommate`, branched from `main` @ `4055771`
**Date:** 2026-12-01
**Status:** Implementation and verification complete on the dev rig. NOT deployed, NO production schema changes. The DRAFT migration awaits owner approval.

---

## 1. Initial repository state and baseline

| Item | Value |
|---|---|
| Branch at start | `main` @ `4055771` (docs-only commit on top of `ad93c96` = `origin/main`, the deployed build) |
| Working tree | Clean (no uncommitted changes) |
| Other work in flight | `chore/hfr-hardening-followup` (Rounds 71–72) exists on an unmerged branch; its stale worktree was `prunable` and no other agent was active. **It was left untouched and unmerged** — its large divergence (including ~17k deleted lines of unused components) is a separate owner decision. |
| Dev environment | PGlite (Postgres 16 WASM) wire-protocol rig on `127.0.0.1:5522` + `next dev` on port 3000, started via `scripts/restart-dev.sh` (the sanctioned boot path) |
| Pre-existing roommate functionality | **None.** Verified by case-insensitive search of `src/`, `prisma/`, `docs/` for roommate / room-mate / shared-accommodation identifiers: zero matches. |
| Schema provider | `postgresql` (Supabase in production; PGlite rig in dev). `db:push` is guarded against production by `scripts/db-push-guard.mjs`. |

**Baseline test results (run BEFORE any code change, on the deployed `main` code and again on the final schema — identical outcomes):**

| Suite | Result |
|---|---|
| `scripts/authz-regression-tests.mjs` | 67/67 PASS |
| `scripts/finance-pipeline-tests.mjs` | 166/166 PASS |
| `scripts/kyc-pipeline-tests.mjs` | 80/80 PASS |
| `scripts/deal-uniqueness-tests.mjs` | 18/18 PASS |
| `scripts/image-pipeline-tests.mjs` | ALL CHECKS PASSED |
| `bunx tsc --noEmit` | 0 errors |
| `bun run lint` (ESLint) | 0 findings |

Two baseline suite executions produced lock-collision failures (`Unable to acquire lock at .next/dev/lock`) purely because one suite's Next.js instance had not released the lock before the next started in the batch — both suites were re-run individually and passed. This is a batch-sequencing artifact of the harnesses, not an application defect.

**Environment incident found and corrected during inspection:** the sandbox `next dev` had been started with a `file:` DATABASE_URL against a `postgresql` schema provider — every DB query 500'd (pages rendered empty states). Restarting through `scripts/restart-dev.sh` (which pins the PGlite socket URL) restored the rig. No code change involved.

---

## 2. Existing roommate functionality discovered

None. The concept document ("Need A Roomate" button) had not been implemented in any form — no button, no route, no table, no partial branch work.

---

## 3. The concept, and how every functionality roots in it

The owner's concept (quoted in the work order):

> 'We have added another button (Need A Roomate) on our Webapp that leads to a number of people that need Roomates and thoes looking for Roomates, these provide Location, Number of bedrooms and other rooms in the house, gender of the roomate needed, age of both the Current ocupant and the one they are looking for, at least 5 pictures of the house in and out if its the current ocupant, Amount the current ocupant shall be paying and the amount the new roomate is expected to pay, there shall be space for the person looking for the roomate shall add a comment or Rules.'

Concept → implementation traceability (nothing implemented outside this table plus the workflow items in §4):

| Concept element | Implementation |
|---|---|
| Button "Need A Roomate" | Public nav item "Need a roommate" (site header, mobile menu, footer) → `/roommates` |
| Leads to people that need roommates AND those looking for roommates | Discovery page with two post types, `offering_room` ("Has a room to share") and `seeking_room` ("Looking for a room"); type tabs first, filters second |
| Location | Structured `neighbourhood` (service-area picker) + free-text landmark note |
| Number of bedrooms | `bedroomsTotal` on offering posts ("Bedrooms in the unit") |
| Other rooms in the house | "Other rooms & shared facilities" text section (`sharedFacilitiesText`) |
| Gender of the roommate needed | `genderPreference` (any / female / male), rendered as "Roommate welcome"; also a discovery filter |
| Age of BOTH the current occupant and the one they are looking for | `occupantAge` ("Your age") + `ageMinPreferred` / `ageMaxPreferred` ("Preferred age from/to"); rendered on detail ("Current occupant age", "Preferred age") |
| At least 5 pictures of the house in and out if it's the current occupant | `MIN_PHOTOS_OFFERING_POST = 5` enforced at submission (422 `ROOMMATE_PHOTOS_REQUIRED`); photo upload guidance says "inside AND outside"; 12-photo ceiling |
| Amount the current occupant shall be paying | `monthlyRentTotal`, labelled in the UI with the concept's words: "Amount you pay now" (form/preview/manage) / "The occupant pays" (detail) |
| Amount the new roommate is expected to pay | `roommateContribution`, labelled "Amount the new roommate pays" / "The new roommate pays"; server-refused above the total rent |
| Space for a comment or Rules | "Comment / house rules" text section (`houseRulesText`), rendered verbatim on the detail page |

**No other functionalities were invented.** Specifically absent by design: no chat system, no matching algorithm, no notification badges, no payment/escrow integration, no verification badges. Where the owner's original work order required workflow machinery (moderation, interest, reporting — §4), that was built per the brief, in the smallest honest form.

---

## 4. Workflow requirements from the owner's brief (not inventions — mandated items)

The implementation task itself required: an admin review before public visibility, an interest/enquiry workflow, reporting of suspicious posts, rate limiting, ownership/role enforcement, and honest labelling. These were implemented as follows:

- **Moderation lifecycle** — `draft → pending_review → published → closed`, with `rejected` (poster sees the reviewer's note, may edit and resubmit) and `removed` (admin takedown). Approval-before-publication is absolute: discovery and the public detail route filter on `state = published`; strangers get the same 404 for an unapproved post as for a missing one (no existence leak).
- **Interest** — one enquiry per user per post (unique constraint); a duplicate is a 409; withdraw re-opens the SAME row (no inbox-spam rows); message required (10–1000 chars); owner gets one reply note and can close the enquiry. This is a structured enquiry, NOT chat — nothing pretends otherwise in the UI copy.
- **Privacy** — display names only cross an enquiry in either direction; no phone number or email ever leaves a profile through the feature (asserted by automated test: the ledger responses are checked for the absence of both parties' phone numbers).
- **Reports** — one per reporter per post, five fixed reasons, lands in the platform center with the audit trail; resolving is admin bookkeeping (dismiss / actioned), never an automatic takedown.
- **Honest labelling** — landlord permission (`confirmed` / `not_confirmed`) is stored and rendered as the POSTER's statement: "This is their statement, not a platform check." Nothing on a roommate post is ever presented as platform-verified; roommate photos never enter the listing-photo provenance vocabulary.
- **Rate limiting** — post creation, interest, reports and photo uploads run through the existing memory+shared-window limiters, fail-open, 429 with Retry-After.

---

## 5. Features implemented

**Discovery and entry (public, no sign-in needed to browse):**
- `/roommates` — the "Need a roommate" page: type tabs (All / Has a room to share / Looking for a room), filters (where, area, room, welcome, up-to-per-month), sorting (newest, contribution low→high), URL-addressable filter state (plain GET form, same pattern as `/properties`), pagination, honest empty states.
- `/roommates/[id]` — post detail: gallery with keyboard/ARIA navigation, all structured facts, description, other rooms & shared facilities, comment / house rules, interest panel, report control, admin remove control when staff views a live post.

**Posting (authenticated tenants and landlords):**
- `/account/roommate` — the hub: my posts (state badges + next-step guidance), enquiries received, enquiries expressed; two separate create CTAs for the two use cases.
- `/account/roommate/new?type=offering_room|seeking_room` — one form, two distinct use cases, with a **preview step** showing exactly what will be saved before anything is; creates a DRAFT.
- `/account/roommate/[id]` — manage page: photograph manager (upload/remove, live 5-of-minimum counter, closed-state freeze), lifecycle controls (submit for review / close / delete with confirm gates), enquiries with reply/close, review note display.
- `/account/roommate/[id]/edit` — edit form; editing a LIVE post returns it to review (never quietly swapped behind the feed).

**Administration:**
- `/platform/roommates` — the review queue (submitted posts with photos, facts and counts), approve/reject/remove with a required note for refusal/removal, the reports table with resolve controls, recent decisions trail. Nav badge carries pending+reports workload.
- Public detail page carries the admin remove control for live posts (removal happens while the post, its reports and context are in view).

**Navigation integration:** site header/footer ("Need a roommate"), tenant portal sidebar (Roommate), landlord portal sidebar (Roommate), platform center sidebar (Roommate review with count). Admin portal sidebar deliberately unchanged (admins moderate from the platform center; they browse discovery like anyone).

---

## 6. Files and database models changed

**New files (feature):**

| File | Purpose |
|---|---|
| `prisma/migrations/20261112120000_roommate_posts/migration.sql` | **DRAFT — NOT APPLIED** production migration (purely additive; see §16) |
| `src/server/roommate.ts` | The domain service: validation, lifecycle, interests, reports, moderation, audit |
| `src/app/(site)/roommates/page.tsx` | Public discovery |
| `src/app/(site)/roommates/[id]/page.tsx` | Public detail |
| `src/app/(site)/roommates/[id]/roommate-gallery.tsx` | Client gallery island |
| `src/app/(site)/roommates/[id]/interest-panel.tsx` | Client interest/report island |
| `src/app/(portal)/account/roommate/page.tsx` | Tenant/landlord hub |
| `src/app/(portal)/account/roommate/new/page.tsx` | Create (both types) |
| `src/app/(portal)/account/roommate/roommate-post-form.tsx` | Client create/edit form with preview step |
| `src/app/(portal)/account/roommate/[id]/page.tsx` | Owner manage page |
| `src/app/(portal)/account/roommate/[id]/edit/page.tsx` | Edit |
| `src/app/(portal)/account/roommate/[id]/photo-manager.tsx` | Client photo manager |
| `src/app/(portal)/account/roommate/[id]/post-controls.tsx` | Client lifecycle controls |
| `src/app/(portal)/account/roommate/[id]/enquiry-actions.tsx` | Client reply/close controls |
| `src/app/api/v1/roommate/posts/route.ts` | GET discovery feed / POST create |
| `src/app/api/v1/roommate/posts/mine/route.ts` | GET own posts |
| `src/app/api/v1/roommate/posts/[id]/route.ts` | GET detail / PATCH edit / DELETE |
| `src/app/api/v1/roommate/posts/[id]/submit/route.ts` | POST submit |
| `src/app/api/v1/roommate/posts/[id]/close/route.ts` | POST close |
| `src/app/api/v1/roommate/posts/[id]/photos/route.ts` | POST upload / DELETE remove |
| `src/app/api/v1/roommate/posts/[id]/interest/route.ts` | POST express / DELETE withdraw |
| `src/app/api/v1/roommate/posts/[id]/report/route.ts` | POST report |
| `src/app/api/v1/roommate/interests/mine/route.ts` | GET both enquiry ledgers |
| `src/app/api/v1/roommate/interests/[id]/[action]/route.ts` | POST reply/close (owner) |
| `src/app/api/v1/admin/roommate/queue/route.ts` | GET moderation queue |
| `src/app/api/v1/admin/roommate/reports/route.ts` | GET reports |
| `src/app/api/v1/admin/roommate/reports/[id]/route.ts` | POST resolve report |
| `src/app/api/v1/admin/roommate/[id]/decision/route.ts` | POST approve/reject/remove |
| `src/app/platform/(center)/roommates/page.tsx` | Admin moderation page |
| `src/app/platform/(center)/roommates/moderation-controls.tsx` | Client decision/report controls |
| `scripts/roommate-journey-tests.mjs` | The E2E journey suite (self-booting isolated rig) |

**Modified files (all additive or interface-width):**

| File | Change |
|---|---|
| `prisma/schema.prisma` | +4 models (`RoommatePost`, `RoommatePostPhoto`, `RoommateInterest`, `RoommatePostReport`), +7 enums, back-references on `Party`/`MediaAsset`/`Neighbourhood`. The whitespace "deletions" in the diff are `prisma format` column realignment — the semantic diff (`prisma migrate diff` old→new) is 33 CREATE-type statements, zero drops/edits of existing objects. |
| `src/server/media.ts` | +`uploadRoommatePostMedia`, +`deleteRoommatePostPhoto`, +`deleteRoommateMediaAssets` (same transactional rows+bytes contract), +one clause in `resolveMediaAccess` (published-post imagery publicly readable — see §14) |
| `src/server/http.ts` | +6 domain-error→HTTP mappings (404/403/409 per the repo's table) |
| `src/lib/api.ts` | +5 in-process GET resolvers (discovery, detail, mine, interests, admin queue/reports) placed correctly relative to the authentication gate and the `/mine`-vs-`/:id` ordering rule |
| `src/app/ui.tsx` | +`RoommateCard`, +label maps (type/room/gender) |
| `src/app/site-chrome.tsx` | +nav + footer links |
| `src/app/(portal)/layout.tsx` | +Roommate nav item (tenant + landlord groups) |
| `src/app/platform/(center)/layout.tsx` | +Roommate review nav item with degrade-to-null workload count |

**Database models (new tables, snake_cased):** `roommate_post`, `roommate_post_photo`, `roommate_interest`, `roommate_post_report`. Money columns (`monthly_rent_total`, `roommate_contribution`, `deposit_amount`, `budget_max`) are BIGINT shillings crossing the wire as strings, exactly like `listing.monthly_rent`. No existing table, column, index or constraint was touched. No financial machinery (deals/ledger/PSP) reads or writes any of it.

---

## 7. New routes and permissions

| Route (HTTP) | Methods | Who |
|---|---|---|
| `/api/v1/roommate/posts` | GET | Public (published only; filters narrow) |
| `/api/v1/roommate/posts` | POST | `tenant`, `lister` (rate-limited) |
| `/api/v1/roommate/posts/mine` | GET | authenticated owner |
| `/api/v1/roommate/posts/:id` | GET | public if published; owner/admin otherwise; **strangers get 404, not 403** |
| `/api/v1/roommate/posts/:id` | PATCH / DELETE | owner only (DELETE blocked while `published`) |
| `/api/v1/roommate/posts/:id/submit` | POST | owner (`draft`/`rejected` → `pending_review`; offering needs ≥5 photos) |
| `/api/v1/roommate/posts/:id/close` | POST | owner (`pending_review`/`published` → `closed`) |
| `/api/v1/roommate/posts/:id/photos` | POST / DELETE | owner; upload rate-limited; ≤12 photos |
| `/api/v1/roommate/posts/:id/interest` | POST / DELETE | `tenant`/`lister`, not own post, published only; POST rate-limited; unique per user |
| `/api/v1/roommate/posts/:id/report` | POST | `tenant`/`lister`, not own post, published only; unique per reporter |
| `/api/v1/roommate/interests/mine` | GET | authenticated |
| `/api/v1/roommate/interests/:id/reply|close` | POST | post owner only |
| `/api/v1/admin/roommate/queue` | GET | `admin` (HTTP route AND in-process resolver both enforce) |
| `/api/v1/admin/roommate/reports` (+`/:id`) | GET / POST | `admin` |
| `/api/v1/admin/roommate/:id/decision` | POST | `admin`; approve/reject require `pending_review`, remove requires `published`; **a note is required for reject/remove** |

Staff (`foo`) has no roommate surface anywhere — creating, expressing interest and moderating are all refused (verified). `admin` cannot create posts or express interest (staff write no peer adverts) but moderates and views any state.

---

## 8. Roommate listing lifecycle

```
draft ──submit──▶ pending_review ──approve──▶ published ──close──▶ closed
  ▲                  │     └──reject(note)──▶ rejected ─┐
  └────── edit & resubmit ──────────────────────────────┘
published ──remove(note)──▶ removed
```

- Owner edits allowed in `draft / rejected / pending_review / published`; a published edit **re-enters review** (post leaves discovery, photos lose public readability, until re-approved).
- Owner deletion allowed from `draft / rejected / pending_review / closed`; a `published` post must be closed first (two deliberate steps). Deletion removes photos rows, interest rows, report rows, media asset rows AND stored bytes (rows first in one transaction, bytes compensated after).
- Administrator decisions: `approve` (→published, sets `publishedAt`), `reject` (→rejected with note), `remove` (→removed with note). Refusing without a note is refused at the API (400) and prevented in the UI.
- Audit events (append-only `audit_event`): `roommate_post_created / edited / submitted / published / rejected / closed / removed / deleted`, `roommate_photo_uploaded / deleted`, `roommate_interest_expressed / withdrawn / replied / closed`, `roommate_post_reported`, `roommate_report_dismissed / actioned`.

---

## 9–12. Role verification results

Classification: **PASS** = executed and verified; **FAIL** = attempted and failed; **BLOCKED** = dependency unavailable; **N/I** = not implemented; **N/A** = does not apply.

### 9. Tenant (accounts: Grace Achieng +256700100210, Daniel Okello +256700100211)

| Action | Result | Evidence |
|---|---|---|
| Registration / login / logout | PASS | Real `/api/v1/auth/register` + login (201/200) in suite §0; browser sign-in/out exercised repeatedly |
| Profile / identity / security pages | PASS | Portal renders; identity page untouched by this work |
| Property browsing, search, filters, detail | PASS | `/properties` renders (honest empty state on empty rig); filters unchanged (suite: `public search still serves the feed`) |
| Viewing requests, deals, saved homes | PASS (regression) | finance 166/166 + authz 67/67 cover these journeys end-to-end; no code touched |
| Roommate discovery + filters | PASS | Browser: discovery renders both types; suite §4: postType/gender/budget/area/search filters all correct |
| Roommate post creation (offering + seeking) | PASS | Browser (Grace, preview → draft → manage page); suite §1/§5 |
| Photo upload (5) + minimum gate | PASS | Browser: 5 uploads through the real pipeline; suite §2: 422 below minimum, 415 for non-images |
| Submit for review | PASS | Browser ("Sent for review…"); suite §3 |
| Express interest / withdraw / re-express | PASS | Browser (Daniel): message sent, thread visible; suite §6 incl. duplicate-409 and same-row re-open |
| Owner reply visible to enquirer | PASS | Browser: Daniel reads Grace's reply in his ledger; suite §6 |
| Report a suspicious post | PASS | Suite §8 (201; duplicate 409; own-post 400; unknown reason 400) |
| Access restrictions vs landlord/admin functions | PASS | Portal role gates render per role; API re-authorises (suite §7: cross-role mutations all 403/404) |

### 10. Landlord (account: Sarah Nabukenya +256700100001, `lister` role)

| Action | Result | Evidence |
|---|---|---|
| Registration / login / portal | PASS | Browser sign-in → `/landlord` portfolio |
| Property creation flow renders | PASS | `/landlord/properties/new` renders all sections unchanged |
| Roommate nav presence | PASS | Landlord sidebar carries "Roommate" |
| Roommate posting (the intended landlord path) | PASS | Suite §8: lister creates → 5 photos → submits → admin approves → published. Landlords use the same posting workflow as tenants; no separate landlord roommate permission was invented |
| Viewing enquiries / deals / earnings / KYC surfaces | PASS (regression) | kyc 80/80, finance 166/166, deal 18/18 |
| Access restrictions vs tenant/admin functions | PASS | Moderation endpoints 403 for non-admin (suite §3) |

### 11. Administrator (platform owner +256700100030)

| Action | Result | Evidence |
|---|---|---|
| Login and platform center access | PASS | Browser: lands on `/platform` after sign-in |
| Roommate review queue with workload badge | PASS | Browser: nav "Roommate review 1 pending"; queue renders post, facts, photos, controls |
| Approve → published | PASS | Browser: "Decision recorded - the post is now published"; post appears in public discovery immediately |
| Reject with note / approve-gates | PASS | Suite §3: reject-without-note 400; rejected post shows note to owner, stays 404 to strangers |
| Remove live post with note | PASS | Suite §8: removed → 404 to strangers; remove-without-note 400 |
| Reports queue and resolution | PASS | Suite §8: report lands with reason; resolve actioned/dismiss; re-resolve 409 |
| User management, KYC review, listings, transactions, finance, settings | PASS (regression) | kyc 80/80, finance 166/166, authz 67/67 — untouched surfaces |
| Audit trail carries roommate events | PASS | `/ops/audit` renders; API shows all 15 roommate event types with real counts (created 5, published 5, photo_uploaded 20, interest_* etc.) |
| Moderation persistence | PASS | Suite §10: DB rows hold the exact states the API returned |

### 12. Field Operations Officer (`foo`)

| Action | Result | Evidence |
|---|---|---|
| Login and role restrictions | PASS | Officer provisioned via the real `/api/v1/ops/staff` path; signs in |
| Roommate create / interest / moderation | PASS (refused) | Suite: create 403, interest 403, moderation 403, queue 403 — officers have no roommate surface, and none was added (permissions preserved) |
| Assigned inspections, evidence uploads, field reports | PASS (regression) | authz 67/67 covers dispatch/markNoShow/media windows; officer code untouched |

---

## 13. Cross-role journey results

**Property journey** (landlord → listing → admin → tenant → viewing → deal): covered by the standing regression suites — finance 166/166 executes the full deal pipeline (agreement → escrow → move-in → commission → settlement) and authz 67/67 the viewing/dispatch paths, both against the new schema on isolated rigs. **PASS — unchanged.**

**Roommate journey** (the five MIIC demo priorities):

| # | Demo step | Result |
|---|---|---|
| 1 | A person creates a roommate post | **PASS** — browser (Grace): concept-shaped offering form → preview → draft → 5 photos → submit; API suite §1/§2 |
| 2 | Another person discovers and inspects it | **PASS** — browser: post visible in `/roommates` after approval; Daniel opens the detail with all concept facts |
| 3 | They can express interest | **PASS** — browser: Daniel's message delivered; duplicate/self/anonymous/staff refusals proven in suite §6 |
| 4 | The post owner can manage the enquiry | **PASS** — browser: Grace receives it (display name only), replies; Daniel reads the reply |
| 5 | An administrator can review and moderate | **PASS** — browser: queue → approve → published; suite §3/§8: reject/remove/reports |

**Roommate-seeker journey**: create seeking post (no photo minimum — a seeker has no house to photograph), submit, approve, discoverable under its own type, another user expresses interest, owner receives it, post editable/closable. **PASS** (suite §5/§6/§7).

**Persistence proofs**: suite §10 reads `roommate_post`, `roommate_post_photo`, `roommate_interest`, `audit_event` rows directly from the rig database and confirms they hold exactly what the API asserted, including cascaded media deletion. **PASS.**

---

## 14. Security and privacy findings

**Enforced server-side (all re-verified by the suite):**
- Authentication required for every mutation; role allow-lists per route (`requireRole`) — admins and officers cannot post or enquire; the public feed and detail 404 (not 403) for unpublished states to strangers.
- Ownership isolation: every owner mutation re-checks `poster_party_id` server-side → 403 `NOT_YOUR_ROOMMATE_POST`; photo removal requires the asset to belong to the caller's own post; interest reply/close requires post ownership.
- State machine: every lifecycle mutation validates the current state → 409 `ROOMMATE_POST_STATE` (no jump-cuts, no closing a draft, no approving a published post).
- Inputs validated in the service layer: shillings as integer strings with a 100M ceiling; contribution ≤ total rent; age bounds 16–99 with min ≤ max; stay months 1–36; text length bounds; move-in dates not in the past; seeking posts refuse accommodation facts; type-specific required facts enforced.
- Uploads: magic-byte sniffing (JPEG/PNG/WebP), declared-MIME cross-check, 4 MB cap, pixel-bomb guard, EXIF/GPS-stripped WebP renditions, transactional rows+bytes with compensation — the exact pipeline every other image uses. A renamed PDF is refused 415 **before** any ownership check.
- Rate limits: creation, interest, reports, uploads — 429 with Retry-After; memory + shared durable counter where the table exists (the rig's schema includes it; production behaviour stays fail-open until its migration is applied by the owner).
- Duplicates: one interest per user per post (unique), one report per reporter per post (unique), enforced at the DB.
- Privacy: enquiries carry display names only (automated assertions that neither party's phone appears anywhere in the ledgers); landlord permission rendered as self-reported; no verified badges anywhere on the feature.
- Photo visibility follows publication state: public only while the post is `published`; the edit-to-review and close transitions were verified to **remove** public readability of the imagery (suite §7). The single extension to `resolveMediaAccess` is one additive clause (published-post check before the uploader/staff checks; the poster is always the uploader, so their pre-publication access is unchanged). No existing access rule was weakened — listing/KYC behaviour is covered by the image suite (38 checks) and authz suite.

**Findings (no blocking defects):**
1. **Seed-tool password hash mismatch (pre-existing, out of scope):** `scripts/seed-demo.mjs` writes `scrypt$…` credential hashes while the auth stack verifies bcrypt — seeded demo accounts cannot sign in. The QA suites self-register through the real API and are unaffected. Reported for the owner; not fixed here (touching seed tooling is outside this feature's scope and the work order forbids inventing fixtures).
2. **Area-picker scoping:** the roommate create form and discovery filters initially inherited the property page's "areas with live listings" filter, which yields an empty picker on a fresh instance. Corrected during browser verification: roommate surfaces list every service-area neighbourhood (posts are not listing-tied).
3. **Preview save bug (found and fixed by browser verification):** the preview step's Save button sat outside the hidden fields form and `closest('form')` walked only ancestors → every first save failed with "Could not reach House For Rent". Fixed by locating the form by id (the same DOM the preview read, so payload and preview cannot diverge).

---

## 15. Known defects and incomplete functionality

1. **Production build not run — BLOCKED.** The sandbox explicitly forbids `bun run build` (single-port dev-server constraint; building would clobber the running dev server's `.next`). Substitutes performed: `tsc --noEmit` (0 errors), ESLint (0 findings), full E2E over real HTTP on an isolated rig, and interactive browser verification. A production build must be run by CI/on the owner's machine before any deployment.
2. **DRAFT migration not applied to production** (by design — §16). The feature is fully live on the dev rig whose schema comes from `prisma/schema.prisma`.
3. **`seed-demo.mjs` bcrypt/scrypt mismatch** — pre-existing, documented above, untouched.
4. **Suite display-name artifact:** the demo accounts were first registered by the QA harness with suite-styled display names; they were renamed to clean demo names (Grace Achieng / Daniel Okello / Sarah Nabukenya) directly in the dev rig for the presentation. Production is unaffected (production has none of these accounts).
5. **No batch photo reorder** — photos render in upload order; reordering was not in the concept and was not built.
6. **No roommate moderation activity in the ops console** — moderation lives in the platform center (admin) only. Field officers have no roommate surface by design.

---

## 16. Items requiring human approval

1. **Apply `prisma/migrations/20261112120000_roommate_posts/migration.sql` to production.** Purely additive (7 enum types + 4 tables + indexes; every FK references the new tables or originates from them; zero existing objects touched). Apply through the rails after review:
   `TARGET_DATABASE_URL='…' ALLOW_PROD_MIGRATION=yes node scripts/apply-migration.mjs prisma/migrations/20261112120000_roommate_posts/migration.sql`
2. **Deploy** the branch to Vercel after a production build passes. Nothing has been pushed or deployed; `houseforrentug.vercel.app` still runs `main` without the feature.
3. **Owner decision (carried over):** whether to merge `chore/hfr-hardening-followup` before or after this branch. No conflict resolution was attempted, per the work order's "do not merge blindly".
4. **Owner decision (pre-existing):** the `seed-demo.mjs` hash mismatch noted above.

---

## 17. Automated test and build results (final state)

| Check | Result |
|---|---|
| `scripts/roommate-journey-tests.mjs` (new, self-booting isolated rig, real HTTP) | **114/114 PASS** (ran twice — idempotent) |
| `scripts/authz-regression-tests.mjs` | 67/67 PASS |
| `scripts/finance-pipeline-tests.mjs` | 166/166 PASS |
| `scripts/kyc-pipeline-tests.mjs` | 80/80 PASS |
| `scripts/deal-uniqueness-tests.mjs` | 18/18 PASS |
| `scripts/image-pipeline-tests.mjs` | ALL CHECKS PASSED |
| `bunx tsc --noEmit` | 0 errors |
| `bun run lint` | 0 findings |
| Production build | **BLOCKED** (sandbox constraint; §15.1) |
| CJK scan of all touched source (`src/`, new migration, new suite) | 0 matches |

The journey suite covers: creation validation gates (7 refusals), the five-photo minimum (422) and its satisfaction, magic-byte refusal (415), submission/ownership/state refusals, the full moderation triangle with note gates, discovery filters (type/gender/budget/area/search), the seeking-post flow, the interest lifecycle (express/duplicate/withdraw/re-express/reply/close + cross-role refusals), ownership isolation (edit/close/delete/photos cross-role 403s), edit-to-live re-review including media de-publication, close-then-delete with byte cleanup, reports (file/duplicate/resolve/re-remove gates), all 12 audit event families, and direct database persistence proofs.

---

## 18. Browser verification evidence (interactive dev rig)

All five demo journeys were executed in a real browser (Chromium via Agent Browser) against `http://localhost:3000`:

- Poster (Grace, tenant): signed in → portal sidebar shows "Roommate" → create CTA → full offering form (concept-rooted labels) → preview shows every fact exactly → draft saved (201 in server log) → manage page → five photographs uploaded through the file input → "Send for review" → "Sent for review…" status. Screenshots: `manage-photos.png`.
- Admin: signed in → platform nav "Roommate review **1** pending" → queue renders the submitted post with facts/photos → "Approve and publish" → "Decision recorded - the post is now published." Screenshots: `admin-queue2.png`.
- Anonymous + seeker (Daniel): discovery shows "2 roommate posts" with the approved offering post and its facts → detail page (gallery, all concept facts, honest landlord-permission line) → interest message sent → status shown on the post. Screenshots: `detail-seeker.png`, `mobile-detail.png`, `mobile-discovery.png` (iPhone 14 viewport: clean stacked layout, 44px+ touch targets).
- Owner enquiry management (Grace): hub lists the enquiry under "Enquiries on my posts" → manage page → "Write a reply" → reply sent → Daniel's ledger shows "Their reply: Hi Daniel, yes - Saturday at 11…". Screenshot: `owner-reply.png`.
- Regression spot-checks in-browser: homepage nav (new button present), `/properties` honest empty state, landlord portfolio + property form unchanged, `/ops/audit` renders, platform center loads.

Server-side evidence: `dev.log` carries the real requests (`POST /api/v1/roommate/posts 201`, `POST …/submit 200`, media uploads 201, moderation POSTs) with zero unhandled errors during the session.

---

## 19. Git state of this delivery

- Branch `feat/roommate` (local only, not pushed), one commit on top of `main` @ `4055771`.
- 8 modified files (+820/−101, of which −101 is `prisma format` realignment) and 31 new files.
- Nothing deployed; production untouched; no production credentials used.

## 20. Demonstration script (MIIC)

1. Open `/roommates` — show both post types and the concept's fields on the cards.
2. As Grace: "I have a room to share" → fill → **Review before saving** (preview) → Save draft → add 5 photos (show the in-and-out guidance and the 5-of-minimum counter) → Send for review.
3. As the platform owner: `/platform/roommates` → inspect → **Approve and publish**.
4. Back on `/roommates` (anonymous): the post is live → open it → walk the facts and the honest "self-reported" landlord line.
5. As Daniel: sign in → Express interest with a message.
6. As Grace: reply to the enquiry (show "display name only — no contact details").
7. As Daniel: read the reply in "My enquiries".
8. As the platform owner: show the audit trail (`/ops/audit` API) — every step of the demo is on the record.
