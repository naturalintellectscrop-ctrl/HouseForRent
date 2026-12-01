/**
 * The API contract: the shapes the backend returns, and the helpers that
 * fetch them.
 *
 * SANDBOX ADAPTATION (worklog.md §D-1): in the real repository this module
 * performs HTTP against the NestJS API (`API_BASE_URL`). Here the web app
 * and the API are one Next.js process, so `apiGet`/`api` dispatch
 * IN-PROCESS to the same service layer the /api/v1 route handlers use -
 * one implementation of the business rules, reached through the same
 * contract shapes. The browser mutations still go over real HTTP
 * (/api/v1/...), so every user journey crosses an API boundary exactly as
 * it does in production.
 *
 * `contract.ts` imports nothing server-only, so client components can take
 * its TYPES; this module resolves sessions and reads the database, so it
 * must never be imported from a client component.
 */
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import {
  publicSearch,
  publicDetail,
  findForLister,
  getListingForLister,
  effectiveCommissionRate,
  freshnessWindowDays,
  configIntValue,
  listServiceAreaNeighbourhoods,
  adminVerificationQueue,
  type PhotoView,
} from '@/server/listings';
import { findForTenant, findForOfficer, dispatchQueue, getViewingDetail, findIntroductions, assignableOfficers } from '@/server/viewings';
import { findMandatesForLister, findMandatesForOps } from '@/server/mandates';
import { findForParty, getDealForCaller, listDealsForOps, landlordFinancials } from '@/server/deals';
import { isSaved, listSaved } from '@/server/saved';
import { recentActivity } from '@/server/activity';
import {
  roommateDiscovery,
  roommateDetailForViewer,
  myRoommatePosts,
  myRoommateInterests,
  adminRoommateQueue,
  type RoommateDiscoveryFilters,
} from '@/server/roommate';
import {
  adminUserDirectory,
  adminPartyDetail,
  adminNeighbourhoodDirectory,
  recentAuditEvents,
  recentReconciliationChecks,
} from '@/server/ops';
import { everyPostingBalances } from '@/server/ledger';
import { resolveSession } from '@/server/auth';
import { ApiError } from '@/server/http';
import type { SearchResponse } from './contract';

export * from './contract';
export * from './portal';

/**
 * THE ApiError, re-exported from the HTTP edge (src/server/http) so there is
 * exactly ONE class in the system. This module used to define its own
 * structurally-identical duplicate - and every rejection raised inside the
 * in-process resolvers then fell through jsonError's instanceof/name checks
 * and surfaced as a 500 INTERNAL instead of its real status (a missing
 * listing 404'd as a 500; a non-owner's photo request 500'd instead of 404).
 * Found by the first integrated production E2E (launch-gate round 2).
 */
export { ApiError };

function unauthenticated(): ApiError {
  return new ApiError(401, 'UNAUTHENTICATED', 'not signed in');
}

// ── shapes (identical to the real API contract) ──────────────────────────

export interface Viewing {
  id: string;
  listingId: string;
  tenantPartyId: string;
  conductedByPartyId: string | null;
  conductedByRole: 'foo';
  scheduledFor: string;
  status: 'requested' | 'scheduled' | 'conducted' | 'no_show' | 'cancelled';
  /** When the tenant asked - distinct from the slot they asked for. */
  createdAt: string;
  /** Display context so a row can be recognised without a second fetch. */
  tenantName?: string;
  neighbourhood?: string;
  landmarkText?: string;
  bedrooms?: number;
  monthlyRent?: string;
}

export interface DispatchRow {
  viewing: Viewing;
  listingId: string;
  neighbourhood: string;
  inServiceArea: boolean;
  blockedBy: string[];
}

export interface AssignableOfficer {
  partyId: string;
  displayName: string;
  /** Visits already on their board - dispatch should not be blind to load. */
  assignedCount: number;
}

export interface DispatchQueue {
  total: number;
  rows: DispatchRow[];
  officers: AssignableOfficer[];
}

export interface FieldReport {
  id: string;
  viewingId: string;
  conditionRating: 'excellent' | 'good' | 'fair' | 'poor';
  matchesListing: boolean;
  isAvailable: boolean;
  issuesText: string | null;
  timingNote: string | null;
  mediaAssetIds: string[];
  reportedAt: string;
}

export interface IntroductionRecord {
  id: string;
  viewingId: string;
  tenantPartyId: string;
  listingId: string;
  landlordPartyId: string;
  fooPartyId: string;
  introducedAt: string;
  /** Display context. */
  tenantName?: string;
  landlordName?: string;
  neighbourhood?: string;
  landmarkText?: string;
  dealId?: string | null;
}

export interface LaunchGate {
  gate: number;
  qualifying: number;
  staleExcluded: number;
  freshnessWindowDays: number;
  gateMet: boolean;
  shortfall: number;
  asOf: string;
}

export interface QueueRow {
  listingId: string;
  propertyId: string;
  listerPartyId: string;
  listerName: string;
  listerTier: string | null;
  neighbourhood: string;
  inServiceArea: boolean;
  verificationState: string;
  publicationState: string;
  mandateState: string | null;
  hasAcceptedAgreement: boolean;
  blockedBy: string[];
  createdAt: string;
}

export interface VerificationQueue {
  total: number;
  rows: QueueRow[];
}

export interface ReconciliationCheck {
  id: string;
  runAt: string;
  /** Money, so it arrives as a string (API Spec §2). */
  ledgerBalance: string;
  pspBalance: string;
  isReconciled: boolean;
  discrepancyNote: string | null;
}

export interface Reconciliation {
  latest: ReconciliationCheck | null;
  /** The ledger agreeing with ITSELF - a different problem from the above. */
  internallyConsistent: boolean;
  history: ReconciliationCheck[];
}

// ── admin finance operations console (Phase 2) ────────────────────────

export interface FinanceDuplicateRow {
  eventId: string;
  seenAt: string;
  dealId: string | null;
  instructionId: string | null;
  confirmedAmount: string | null;
  /** resolved | partially_resolved | refund_in_progress | unresolved */
  resolutionState: string;
  resolved: boolean;
  confirmedReturned: string;
  resolutions: Array<{ id: string; state: string; amount: string; createdAt: string }>;
}

export interface RefundRecordRow {
  id: string;
  dealId: string;
  dealStatus: string;
  kind: string;
  state: string;
  amount: string;
  reason: string;
  createdAt: string;
  confirmedAt: string | null;
  failureReason: string | null;
  instructionId: string | null;
  instructionState: string | null;
  retryable: boolean;
}

export interface PendingDealRow {
  id: string;
  status: string;
  updatedAt: string;
  tenantName: string;
  landlordName: string;
  advanceRentSnapshot: string | null;
  depositAmountSnapshot: string | null;
  instructions: Array<{ id: string; kind: string; amount: string; state: string }>;
}

export interface BlockedPayoutRow {
  instructionId: string;
  dealId: string;
  kind: string;
  amount: string;
  state: string;
  blockedReason: string;
}

export interface FinanceAuditEvent {
  id: string;
  eventType: string;
  actorName: string;
  subjectRef: string | null;
  payload: unknown;
  occurredAt: string;
}

/** Mirrors src/server/finance/overview.ts - one implementation, two readers. */
export interface FinanceOverviewData {
  money: {
    collected: string;
    heldInCustody: { rent: string; deposit: string; legacyEscrow: string; total: string; note: string };
    owedToLandlord: string;
    commissionEarned: string;
    providerFeesBorneByHfr: string;
    settledToLandlord: string;
    refunded: { rent: string; deposit: string; commissionReversalPayouts: string };
  };
  psp: {
    mode: string;
    confirmed: { collect: string; release: string; refund: string };
    inFlight: { collect: string; release: string; refund: string };
    failed: { collect: string; release: string; refund: string };
    counts: Record<string, Record<string, number>>;
  };
  workflows: {
    moveInVerificationsOpen: number;
    moveInVerificationsDisputed: number;
    depositDeductionsAwaitingAction: number;
    refundRecordsPending: number;
    refundRecordsFailed: number;
    dealsInFinancialReview: number;
    postSettlementRefundCoordinations: number;
  };
  integrity: { everyPostingBalances: boolean };
  provider: { pspMode: string; depositCustodyConfirmed: boolean; custodyNote: string | null; payoutDispatchNote: string | null };
  pendingPolicyApprovals: ReadonlyArray<{ key: string; question: string; status: string }>;
}

export interface FinanceOperations {
  overview: FinanceOverviewData;
  duplicates: FinanceDuplicateRow[];
  refundRecords: RefundRecordRow[];
  pendingDeals: PendingDealRow[];
  blockedPayouts: BlockedPayoutRow[];
  auditTail: FinanceAuditEvent[];
}

export interface ProviderStatementRow {
  id: string;
  provider: string;
  source: string;
  periodStart: string | null;
  periodEnd: string | null;
  note: string | null;
  lineCount: number;
  createdAt: string;
  importedByPartyId: string;
  counts: Record<string, number>;
  hasExceptions: boolean;
}

export interface ProviderStatementDetail {
  statement: {
    id: string;
    provider: string;
    source: string;
    periodStart: string | null;
    periodEnd: string | null;
    note: string | null;
    lineCount: number;
    createdAt: string;
    importedByPartyId: string;
  };
  counts: Record<string, number>;
  missing: Array<{ instructionId: string; providerRef: string | null; kind: string; amount: string }>;
  providerReportedNet: string;
  internalNetForMatched: string;
  lines: Array<{
    id: string;
    lineRef: string | null;
    providerRef: string;
    kind: string;
    amount: string;
    currency: string;
    occurredAt: string;
    matchState: string;
    matchNote: string | null;
  }>;
}

export interface DealRow {
  id: string;
  status: string;
  neighbourhood: string;
  tenantName: string;
  landlordName: string;
  monthlyRent: string;
  commissionAmount: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DealStates {
  distribution: Record<string, number>;
  total: number;
  rows: DealRow[];
}

export interface DealActionField {
  name: string;
  kind: 'shillings' | 'text';
  label: string;
  hint?: string;
  required: boolean;
}

export interface AvailableDealAction {
  action: string;
  label: string;
  /** Plain-language consequence, written server-side. Shown before acting. */
  consequence: string;
  reversible: boolean;
  movesMoney: boolean;
  fields: DealActionField[];
}

export interface DealFinancial {
  expectedUpfront: string;
  monthlyRentSnapshot: string | null;
  commissionRateBpSnapshot: number | null;
  commissionAmount: string | null;
  heldInEscrow: string;
  owedToLandlord: string;
  commissionRecognised: string;
  funded: string;
  releasedToLandlord: string;
  refunded: string;
  escrowDischarged: boolean;
}

export interface DealTransitionRow {
  id: string;
  fromStatus: string;
  toStatus: string;
  actorPartyId: string;
  actorRole?: string | null;
  reason: string | null;
  occurredAt: string;
}

export interface DealDetail {
  deal: {
    id: string;
    status: string;
    listingId: string;
    tenantPartyId: string;
    landlordPartyId: string;
    introductionRecordId: string | null;
    agreementId: string | null;
    createdAt: string;
    updatedAt: string;
  };
  transitions: DealTransitionRow[];
  listing: {
    id: string;
    monthlyRent: string;
    requiredMonthsUpfront: number;
    depositAmount: string;
    publicationState: string;
    availabilityStatus: string;
    verificationState: string;
  };
  property: {
    id: string;
    propertyType: string;
    bedrooms: number;
    bathrooms: number;
    furnished: string;
    landmarkText: string | null;
    neighbourhood: string;
    inServiceArea: boolean;
  };
  parties: {
    tenant: { partyId: string; displayName: string };
    landlord: { partyId: string; displayName: string };
  };
  financial: DealFinancial;
  availableActions: AvailableDealAction[];
}

export interface ConfigVersion {
  id: string;
  parameterId: string;
  value: unknown;
  effectiveFrom: string;
  createdByPartyId: string | null;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  eventType: string;
  actorPartyId: string | null;
  actorName?: string;
  actorRole?: string | null;
  subjectRef: string | null;
  payload: Record<string, unknown> | null;
  occurredAt: string;
}

/** One row of the admin account directory (GET /v1/admin/users). */
export interface DirectoryRow {
  partyId: string;
  displayName: string;
  primaryPhone: string;
  role: string;
  accountStatus: string;
  identityVerified: boolean;
  /** Landlord accounts only: the relationship they list under. */
  listerTier: string | null;
  listingCount: number;
  dealCount: number;
  createdAt: string;
}

export interface PresentedTerms {
  monthlyRent: string;
  commissionRateBp: number;
  commissionIfLet: string;
  clause: { version: string; heading: string; body: string };
  payer: 'landlord';
  tenantPays: false;
  alreadyAccepted: boolean;
  rateVersionId?: string;
}

/**
 * The listing context a visit record shows the officer - the "where am I
 * going, and what is the tenant working from" block (Task 15). Money is
 * derived SERVER-side (`expectedUpfront` uses the same terms expression the
 * escrow flow funds from) so the console never recomputes a shilling.
 */
export interface ViewingDetailListing {
  id: string;
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  furnished: string;
  neighbourhood: string;
  landmarkText: string;
  monthlyRent: string;
  depositAmount: string;
  requiredMonthsUpfront: number;
  /** Server-derived: rent × months upfront + deposit - the figure a
   * tenant is asked to fund at agreement (same terms expression as escrow). */
  expectedUpfront: string;
  /** True only when the exact predicate the public detail page answers
   * 404 with holds (live + verified + in-corridor), so a rendered link can
   * never dead-end. */
  publiclyVisible: boolean;
}

export interface ViewingDetail {
  viewing: Viewing;
  listing: ViewingDetailListing;
  /** The officer on the visit, once dispatch has named one - the record
   * should say who is going, not just where. */
  officerName: string | null;
  fieldReport: FieldReport | null;
  introduction: IntroductionRecord | null;
  canConduct: boolean;
  whatIsMissing: string[];
}

// ── resolvers ────────────────────────────────────────────────────────────

async function requireCaller() {
  const session = await resolveSession();
  if (!session) throw unauthenticated();
  return session;
}

/**
 * Staff gate for the field-operations reads. The HTTP guards refuse a
 * non-staff caller regardless (NFR-1); this is the same rule where those
 * resolvers are reached IN-PROCESS, so the role boundary holds no matter
 * which surface asks.
 */
async function requireStaffCaller() {
  const caller = await requireCaller();
  if (caller.role !== 'foo' && caller.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'staff surface');
  }
  return caller;
}

async function resolveListingsSearch(sp: URLSearchParams): Promise<SearchResponse> {
  const filters: Parameters<typeof publicSearch>[0] = {};
  const nid = sp.get('neighbourhoodId') ?? sp.get('neighbourhoodIds');
  if (nid) filters.neighbourhoodIds = nid.split(',').filter(Boolean);
  const minRent = sp.get('minRent');
  if (minRent && /^[0-9]+$/.test(minRent)) filters.minRent = BigInt(minRent);
  const maxRent = sp.get('maxRent');
  if (maxRent && /^[0-9]+$/.test(maxRent)) filters.maxRent = BigInt(maxRent);
  const bedrooms = sp.get('bedrooms');
  if (bedrooms && /^[0-9]+$/.test(bedrooms)) filters.bedrooms = parseInt(bedrooms, 10);
  const furnished = sp.get('furnished');
  if (furnished) filters.furnished = furnished;
  const propertyType = sp.get('propertyType');
  if (propertyType) filters.propertyType = propertyType as never;
  const q = sp.get('q');
  if (q) filters.q = q;
  const sort = sp.get('sort');
  if (sort && ['fresh', 'rent_asc', 'rent_desc', 'newest'].includes(sort)) {
    filters.sort = sort as never;
  }
  const limit = sp.get('limit');
  if (limit && /^[0-9]+$/.test(limit)) filters.limit = parseInt(limit, 10);
  const offset = sp.get('offset');
  if (offset && /^[0-9]+$/.test(offset)) filters.offset = parseInt(offset, 10);
  return publicSearch(filters);
}

async function resolveListingDetail(id: string) {
  const detail = await publicDetail(id);
  if (!detail) throw new ApiError(404, 'LISTING_NOT_FOUND', 'that listing does not exist or is not public');
  // The officer's structured verdict on this home, when one exists - the
  // same record the verification queue writes.
  const lastConducted = await db.viewing.findFirst({
    where: { listingId: id, status: 'conducted', fieldReport: { isNot: null } },
    orderBy: { updatedAt: 'desc' },
    include: { fieldReport: true },
  });
  const fieldConfirmed = lastConducted?.fieldReport
    ? {
        conditionRating: lastConducted.fieldReport.conditionRating as 'excellent' | 'good' | 'fair' | 'poor',
        matchesListing: lastConducted.fieldReport.matchesListing,
        isAvailable: lastConducted.fieldReport.isAvailable,
        reportedAt: lastConducted.fieldReport.reportedAt.toISOString(),
      }
    : null;
  // The caller's bookmark state, only when the caller is a signed-in tenant
  // (saving is a tenant surface - anonymous visitors get no toggle).
  const caller = await resolveSession();
  const savedByCaller = caller?.role === 'tenant' ? await isSaved(caller.partyId, id) : null;
  return {
    ...detail,
    neighbourhoodId: '',
    geoLat: null,
    geoLng: null,
    amenities: detail.amenities.map((name, i) => ({ id: String(i), name })),
    fieldConfirmed,
    savedByCaller,
  };
}

async function resolveNeighbourhoods() {
  const rows = await listServiceAreaNeighbourhoods();
  // ONE grouped query instead of one COUNT per neighbourhood. The old
  // version fanned out a parallel count per area - on the pooler that
  // meant a dozen simultaneous sessions per request, which is precisely
  // how a small server-side pool gets exhausted under any concurrency.
  // Same semantics: live + verified listings, counted per neighbourhood.
  const counts = await db.$queryRaw<{ neighbourhoodId: string; count: bigint }[]>`
    SELECT p.neighbourhood_id AS "neighbourhoodId", COUNT(*) AS "count"
    FROM "listing" l
    JOIN "property" p ON p.id = l.property_id
    WHERE l.publication_state = 'live' AND l.verification_state = 'verified'
    GROUP BY p.neighbourhood_id
  `;
  const countByNeighbourhood = new Map(
    counts.map((row) => [row.neighbourhoodId, Number(row.count)]),
  );
  const withCounts = rows.map((n) => ({
    id: n.id,
    name: n.name,
    // No district column: the parent's name is the district-level label.
    district: n.parent?.name ?? null,
    parentId: n.parentId,
    parentName: n.parent?.name ?? null,
    inServiceArea: n.inServiceArea,
    liveListingCount: countByNeighbourhood.get(n.id) ?? 0,
  }));
  return { neighbourhoods: withCounts };
}

async function resolveCommissionRate() {
  const rate = await effectiveCommissionRate();
  return { rateBpOfMonth: rate.rateBpOfMonth, effectiveFrom: rate.effectiveFrom.toISOString() };
}

async function resolveMyListings() {
  const caller = await requireCaller();
  if (caller.role !== 'lister') throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  return findForLister(caller.partyId);
}

/** The signed-in tenant's bookmarked homes (QA round: saved listings). */
async function resolveSavedListings() {
  const caller = await requireCaller();
  if (caller.role !== 'tenant') throw new ApiError(403, 'FORBIDDEN', 'tenant surface');
  return listSaved(caller.partyId);
}

/**
 * The signed-in landlord's money position (QA round: /landlord/earnings).
 * The aggregation is the server's - the page renders what arrives and adds
 * no arithmetic of its own (orientation invariant: the browser never computes
 * business value).
 */
async function resolveLandlordFinancials() {
  const caller = await requireCaller();
  if (caller.role !== 'lister') throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  return landlordFinancials(caller.partyId);
}

/** The signed-in party's recent real events (QA round: activity feed). */
async function resolveActivityMine() {
  const caller = await requireCaller();
  if (caller.role === 'tenant') return recentActivity(caller.partyId, 'tenant');
  if (caller.role === 'lister') return recentActivity(caller.partyId, 'landlord');
  throw new ApiError(403, 'FORBIDDEN', 'activity is a tenant and landlord surface');
}

/**
 * One mandate row, shared by the lister panel and the ops queue (Task 10-b,
 * F-003 second half). Dates are ISO strings; `listerName`/`listerTier` are
 * filled for the ops queue and null on a lister's own rows (they know who
 * they are). The DECISION note is not on this shape - it lives in the audit
 * trail.
 */
export interface MandateRow {
  id: string;
  state: string;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
  property: {
    id: string;
    landmarkText: string;
    neighbourhoodName: string;
    ownerName: string | null;
    /** Ops rows only: links the owner cell to the account detail. */
    ownerId?: string;
  };
  /** Ops rows only: links the lister cell to the account detail. */
  listerPartyId: string | null;
  listerName: string | null;
  listerTier: string | null;
}

/** The signed-in lister's mandates (Task 10-b: the listing page's panel). */
async function resolveLandlordMandates() {
  const caller = await requireCaller();
  if (caller.role !== 'lister') throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  return findMandatesForLister(caller.partyId);
}

/** The ops mandate queue for one state (Task 10-b: /ops/mandates). */
async function resolveAdminMandates(sp: URLSearchParams) {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const state = sp.get('state') ?? 'pending';
  if (state !== 'pending' && state !== 'verified' && state !== 'rejected') {
    throw new ApiError(400, 'VALIDATION', 'state must be pending, verified or rejected');
  }
  return findMandatesForOps({ state });
}

/** The admin's account directory (QA round: /ops/users). */
async function resolveAdminUsers(sp: URLSearchParams) {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const rows = await adminUserDirectory(sp.get('q') ?? undefined, sp.get('role') ?? undefined);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/**
 * One account in full, for /ops/users/[partyId] (Task 13). A
 * subject-scoped read: the service filters every query by this partyId.
 * Dates normalise to ISO so the shape matches what a real HTTP body
 * would carry.
 */
async function resolveAdminPartyDetail(partyId: string) {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const d = await adminPartyDetail(partyId);
  return {
    ...d,
    party: { ...d.party, createdAt: d.party.createdAt.toISOString() },
    properties: d.properties.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })),
    deals: d.deals.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })),
    audit: d.audit.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
  };
}

/** Every neighbourhood with its usage counts, for /ops/areas (Task 13). */
async function resolveOpsNeighbourhoods() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  return { neighbourhoods: await adminNeighbourhoodDirectory() };
}

/**
 * The officers dispatch can send, with their open load (Task 16). One
 * implementation lives in the service (`assignableOfficers`) - the queue
 * and the reassign control both read it, so the two selects can never
 * disagree about who is sendable.
 */
async function resolveOpsOfficers() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  return assignableOfficers();
}

async function resolvePresentedTerms(listingId: string): Promise<PresentedTerms> {
  const caller = await requireCaller();
  if (caller.role !== 'lister') throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  const mine = await getListingForLister(listingId, caller.partyId);
  if (!mine) throw new ApiError(404, 'LISTING_NOT_FOUND', 'not your listing');

  const rate = await effectiveCommissionRate(new Date(), caller.partyId);
  const monthlyRent = BigInt(mine.monthlyRent);
  const commissionIfLet = (monthlyRent * BigInt(rate.rateBpOfMonth)) / 10000n;
  return {
    monthlyRent: mine.monthlyRent,
    commissionRateBp: rate.rateBpOfMonth,
    commissionIfLet: commissionIfLet.toString(),
    clause: {
      version: 'v1',
      heading: 'The circumvention clause',
      body:
        'If the tenant we introduced you to rents this home directly, without going through House For Rent, the full commission becomes payable. Our officers record every introduction with a timestamp and the parties present - that record is what makes this enforceable, and it is why we can keep tenants free and charge you only on success.',
    },
    payer: 'landlord',
    tenantPays: false,
    alreadyAccepted: mine.hasAcceptedAgreement,
    rateVersionId: rate.id,
  };
}

async function resolveListingPhotos(listingId: string) {
  const caller = await requireCaller();
  if (caller.role !== 'lister' && caller.role !== 'admin' && caller.role !== 'foo') {
    throw new ApiError(403, 'FORBIDDEN', 'staff or lister surface');
  }
  // Role membership is not ownership (F-016): a lister reads only their
  // own listing's photography metadata. 404, not 403 - someone else's
  // listing is not disclosed to exist.
  if (caller.role === 'lister') {
    const listing = await db.listing.findUnique({
      where: { id: listingId },
      select: { property: { select: { ownerPartyId: true } } },
    });
    if (!listing || listing.property.ownerPartyId !== caller.partyId) {
      throw new ApiError(404, 'LISTING_NOT_FOUND', 'listing not found');
    }
  }
  const photos = await db.listingPhoto.findMany({
    where: { listingId },
    orderBy: { sortOrder: 'asc' },
  });
  return { photos: photos.map(toContractPhoto) };
}

function toContractPhoto(p: {
  id: string;
  mediaAssetId: string;
  sortOrder: number;
  caption: string | null;
  source: string;
}): PhotoView {
  const base = `/api/v1/media/${p.mediaAssetId}`;
  return {
    id: p.id,
    mediaAssetId: p.mediaAssetId,
    url: `${base}?variant=detail`,
    thumbUrl: `${base}?variant=thumb`,
    cardUrl: `${base}?variant=card`,
    caption: p.caption,
    sortOrder: p.sortOrder,
    source: p.source,
    isFieldVerified: p.source === 'field_officer',
    isDevelopmentFixture: p.source === 'development_fixture',
  };
}

async function resolveMyViewings() {
  const caller = await requireCaller();
  if (caller.role !== 'tenant') throw new ApiError(403, 'FORBIDDEN', 'tenant surface');
  const rows = await findForTenant(caller.partyId);
  return rows.map((v) => ({
    id: v.id,
    listingId: v.listingId,
    status: v.status as never,
    scheduledFor: v.scheduledFor.toISOString(),
    createdAt: v.scheduledFor.toISOString(),
    officerAssigned: Boolean(v.conductedBy),
    listing: {
      monthlyRent: v.listing.monthlyRent,
      bedrooms: v.listing.bedrooms,
      bathrooms: 0,
      propertyType: v.listing.propertyType,
      neighbourhoodName: v.listing.neighbourhoodName,
      landmarkText: v.listing.landmarkText,
      publicationState: 'live',
    },
    whatHappensNext: v.whatHappensNext,
  }));
}

async function resolveAssignedViewings() {
  const caller = await requireCaller();
  if (caller.role !== 'foo' && caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'staff surface');
  const rows = await findForOfficer(caller.partyId);
  return rows.map((v) => ({
    id: v.id,
    listingId: v.listing.id,
    tenantPartyId: '',
    conductedByPartyId: caller.partyId,
    conductedByRole: 'foo' as const,
    scheduledFor: v.scheduledFor.toISOString(),
    status: v.status as never,
    createdAt: v.scheduledFor.toISOString(),
    tenantName: v.tenantName,
    neighbourhood: v.listing.neighbourhoodName,
    landmarkText: v.listing.landmarkText,
    bedrooms: v.listing.bedrooms,
    monthlyRent: v.listing.monthlyRent,
  }));
}

async function resolveDispatchQueue(): Promise<DispatchQueue> {
  // P-1: the dispatch queue is ADMIN-ONLY information - every requested
  // viewing (with tenant names) plus the officer roster with their loads.
  // An officer's work surface is the visits assigned to them
  // (/v1/viewings/assigned/me), never the queue that assigns them. The HTTP
  // route already refused non-admins; this closes the in-process path, and
  // the dispatch page renders the 403 as an explanation.
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');

  const rows = await dispatchQueue();
  const windowDays = await freshnessWindowDays();
  const staleCutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const dispatchRows: DispatchRow[] = [];
  for (const row of rows) {
    const listing = await db.listing.findUnique({
      where: { id: row.listingId },
      include: { property: { include: { neighbourhood: true } } },
    });
    if (!listing) continue;
    const blockedBy: string[] = [];
    if (!listing.property.neighbourhood.inServiceArea) blockedBy.push('outside_service_area');
    if (listing.verificationState !== 'verified') blockedBy.push('field_verification');
    dispatchRows.push({
      viewing: {
        id: row.id,
        listingId: row.listingId,
        tenantPartyId: '',
        conductedByPartyId: null,
        conductedByRole: 'foo',
        scheduledFor: row.scheduledFor.toISOString(),
        status: 'requested',
        createdAt: row.requestedAt.toISOString(),
        tenantName: row.tenantName,
        neighbourhood: row.neighbourhood,
        landmarkText: row.landmarkText,
        bedrooms: row.bedrooms,
        monthlyRent: row.monthlyRent,
      },
      listingId: row.listingId,
      neighbourhood: row.neighbourhood,
      inServiceArea: listing.property.neighbourhood.inServiceArea,
      blockedBy,
    });
  }
  void staleCutoff;

  // One implementation of "who can be sent": shared with the reassign
  // control on the visit record (Task 16), so the two selects can never
  // disagree about who is an assignable officer.
  const officers = await assignableOfficers();

  return {
    total: dispatchRows.length,
    rows: dispatchRows,
    officers,
  };
}

async function resolveViewingDetail(viewingId: string): Promise<ViewingDetail> {
  const caller = await requireCaller();
  if (caller.role !== 'foo' && caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'staff surface');
  const detail = await getViewingDetail(viewingId);
  if (caller.role === 'foo') {
    // P-1: assignment is checked by IDENTITY, not display name (two officers
    // can share a name; a rename would strand the assigned officer's own
    // page). An officer reads a visit they are assigned to - or one that is
    // still SCHEDULED and unassigned, which is the assign-on-report path
    // the field-report flow permits. Everything else (another officer's
    // visits and evidence, unassigned requests dispatch has not offered)
    // is refused without disclosing which case it is.
    const mine = detail.conductedByPartyId === caller.partyId;
    const claimable = detail.conductedByPartyId === null && detail.status === 'scheduled';
    if (!mine && !claimable) {
      throw new ApiError(403, 'NOT_ASSIGNED_OFFICER', 'this visit is assigned to another officer');
    }
  }
  const fieldReport: FieldReport | null = detail.fieldReport
    ? {
        id: '',
        viewingId: detail.id,
        conditionRating: detail.fieldReport.conditionRating as never,
        matchesListing: detail.fieldReport.matchesListing,
        isAvailable: detail.fieldReport.isAvailable,
        issuesText: detail.fieldReport.issuesText,
        timingNote: detail.fieldReport.timingNote,
        mediaAssetIds: [],
        reportedAt: detail.fieldReport.reportedAt.toISOString(),
      }
    : null;
  const introduction = detail.introductionRecord
    ? {
        id: detail.introductionRecord.id,
        viewingId: detail.id,
        tenantPartyId: '',
        listingId: detail.listing.id,
        landlordPartyId: detail.listing.listerPartyId,
        fooPartyId: caller.partyId,
        introducedAt: detail.introductionRecord.introducedAt.toISOString(),
      }
    : null;
  const whatIsMissing: string[] = [];
  if (!fieldReport) whatIsMissing.push('field report');
  return {
    viewing: {
      id: detail.id,
      listingId: detail.listing.id,
      tenantPartyId: '',
      conductedByPartyId: null,
      conductedByRole: 'foo',
      scheduledFor: detail.scheduledFor.toISOString(),
      status: detail.status as never,
      createdAt: detail.scheduledFor.toISOString(),
      tenantName: detail.tenantName,
      neighbourhood: detail.listing.neighbourhoodName,
      landmarkText: detail.listing.landmarkText,
      bedrooms: detail.listing.bedrooms,
      monthlyRent: detail.listing.monthlyRent,
    },
    listing: {
      id: detail.listing.id,
      propertyType: detail.listing.propertyType,
      bedrooms: detail.listing.bedrooms,
      bathrooms: detail.listing.bathrooms,
      furnished: detail.listing.furnished,
      neighbourhood: detail.listing.neighbourhoodName,
      landmarkText: detail.listing.landmarkText,
      monthlyRent: detail.listing.monthlyRent,
      depositAmount: detail.listing.depositAmount,
      requiredMonthsUpfront: detail.listing.requiredMonthsUpfront,
      /** Derived here, once, from the same terms expression the escrow
       * flow funds from - the page renders it, it never computes it. */
      expectedUpfront: (
        BigInt(detail.listing.monthlyRent) * BigInt(detail.listing.requiredMonthsUpfront) +
        BigInt(detail.listing.depositAmount)
      ).toString(),
      /** The exact predicate `publicDetail` answers 404 with, evaluated on
       * the server: a rendered "open the public listing" link cannot 404. */
      publiclyVisible:
        detail.listing.publicationState === 'live' &&
        detail.listing.verificationState === 'verified' &&
        detail.listing.inServiceArea,
    },
    fieldReport,
    introduction,
    officerName: detail.conductedByName ?? null,
    canConduct: detail.status === 'scheduled' && Boolean(fieldReport),
    whatIsMissing,
  };
}

async function resolveIntroductions() {
  // P-1: introduction records are circumvention EVIDENCE - party names and
  // introduction timestamps across the whole book. Staff-only (the HTTP
  // route gates foo|admin), and an officer keeps their own scoping below;
  // the unguarded version previously handed the full book to any
  // authenticated caller that reached this resolver in-process.
  const caller = await requireStaffCaller();
  const rows = await findIntroductions(
    caller.role === 'foo' ? { fooPartyId: caller.partyId } : {},
  );
  return rows.map((r) => {
    let dealId: string | null = null;
    void dealId;
    return {
      id: r.id,
      viewingId: r.viewingId,
      tenantPartyId: r.tenantPartyId,
      listingId: r.listingId,
      landlordPartyId: r.landlordPartyId,
      fooPartyId: r.fooPartyId,
      introducedAt: r.introducedAt.toISOString(),
      tenantName: r.tenantParty.displayName,
      landlordName: r.landlordParty.displayName,
      neighbourhood: r.listing.property.neighbourhood.name,
      landmarkText: r.listing.property.landmarkText,
      dealId,
    };
  });
}

/**
 * TASK 7-b (additive): the introduction EVIDENCE page filters by party id
 * and listing id in its query string; the unfiltered resolver above cannot
 * honour that. This one applies the same filters the real API accepted
 * (tenantPartyId, listingId via the service's where-clause; landlordPartyId
 * against the included relation). Its routing line sits immediately before
 * the unfiltered introductions line - order matters, nothing existing was
 * moved or rewritten, and the mapping is repeated rather than shared for
 * exactly that reason.
 */
function hasIntroductionFilters(sp: URLSearchParams): boolean {
  return (
    sp.has('tenantPartyId') || sp.has('landlordPartyId') || sp.has('listingId')
  );
}

async function resolveIntroductionsFiltered(sp: URLSearchParams) {
  const caller = await requireCaller();
  if (caller.role !== 'foo' && caller.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'staff surface');
  }
  const rows = await findIntroductions({
    ...(caller.role === 'foo' ? { fooPartyId: caller.partyId } : {}),
    tenantPartyId: sp.get('tenantPartyId') ?? undefined,
    listingId: sp.get('listingId') ?? undefined,
  });
  const landlordPartyId = sp.get('landlordPartyId');
  return rows
    .filter((r) => !landlordPartyId || r.landlordPartyId === landlordPartyId)
    .map((r) => ({
      id: r.id,
      viewingId: r.viewingId,
      tenantPartyId: r.tenantPartyId,
      listingId: r.listingId,
      landlordPartyId: r.landlordPartyId,
      fooPartyId: r.fooPartyId,
      introducedAt: r.introducedAt.toISOString(),
      tenantName: r.tenantParty.displayName,
      landlordName: r.landlordParty.displayName,
      neighbourhood: r.listing.property.neighbourhood.name,
      landmarkText: r.listing.property.landmarkText,
      dealId: null,
    }));
}

/** Viewing activity on the landlord's own listings (read-only; ops dispatches). */
async function resolveListerViewings() {
  const caller = await requireCaller();
  if (caller.role !== 'lister') throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  const { findViewingsForLister } = await import('@/server/viewings');
  return findViewingsForLister(caller.partyId);
}

async function resolveIdentityMe() {
  const caller = await requireCaller();
  const consent = await db.consentRecord.findFirst({
    where: { partyId: caller.partyId },
    orderBy: { grantedAt: 'desc' },
  });
  return {
    partyId: caller.partyId,
    displayName: caller.displayName,
    identityVerified: caller.verificationState === 'verified',
    screeningState: caller.verificationState,
    screeningModulesRun: ['identity'],
    consentRecordedAt: consent?.grantedAt.toISOString() ?? null,
    consentPolicyVersion: consent?.policyVersion ?? null,
  };
}

async function resolvePartyDeals() {
  const caller = await requireCaller();
  if (caller.role === 'foo') return [];
  return findForParty(caller.partyId);
}

async function resolveDealDetail(dealId: string): Promise<DealDetail> {
  const caller = await requireCaller();
  const d = await getDealForCaller(dealId, caller.partyId, caller.role);
  return {
    deal: {
      id: d.id,
      status: d.status,
      listingId: d.listing.id,
      tenantPartyId: d.parties.tenant.partyId,
      landlordPartyId: d.parties.landlord.partyId,
      introductionRecordId: null,
      agreementId: null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    },
    transitions: d.transitions.map((t) => ({
      id: t.id,
      fromStatus: t.fromStatus,
      toStatus: t.toStatus,
      actorPartyId: t.actorPartyId ?? '',
      reason: t.reason,
      occurredAt: t.createdAt.toISOString(),
    })),
    listing: d.listing,
    property: d.property,
    parties: d.parties,
    financial: d.financials,
    availableActions: d.availableActions,
  };
}

/** The launch gate: verified-fresh live inventory against the configured bar. */
async function resolveLaunchGate(): Promise<LaunchGate> {
  // P-1: a STAFF read - the ops overview deliberately shows officers the
  // launch gate (it is on their field-work board), but a tenant or lister
  // has no surface here and previously could read it in-process.
  await requireStaffCaller();
  const windowDays = await freshnessWindowDays();
  const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  // The parameter row carries no value - the current value is the latest
  // config version's.
  const gate = await configIntValue('launch_gate_listings', 12);

  const live = await db.listing.count({
    where: {
      publicationState: 'live',
      verificationState: 'verified',
      availabilityConfirmedAt: { gte: cutoff },
      property: { neighbourhood: { inServiceArea: true } },
    },
  });
  const staleExcluded = await db.listing.count({
    where: {
      publicationState: 'live',
      verificationState: 'verified',
      property: { neighbourhood: { inServiceArea: true } },
    },
  });

  return {
    gate,
    qualifying: live,
    staleExcluded,
    freshnessWindowDays: windowDays,
    gateMet: live >= gate,
    shortfall: Math.max(0, gate - live),
    asOf: new Date().toISOString(),
  };
}

async function resolveVerificationQueue(): Promise<VerificationQueue> {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const rows = await adminVerificationQueue();
  return { total: rows.length, rows };
}

async function resolveDealStates(): Promise<DealStates> {
  // P-1: the deal book - every deal with party names, rents and commission -
  // is administrator-only information. The HTTP route gates on admin; the
  // in-process resolver previously did not, so any staff page (or any page
  // that forgot its own gate) could read it.
  await requireAdminCaller();
  const rows = await listDealsForOps();
  const withCommission = await Promise.all(rows.map(async (r) => {
    const deal = await db.deal.findUnique({ where: { id: r.id }, select: { commissionAmount: true } });
    return {
      id: r.id,
      status: r.status,
      neighbourhood: r.neighbourhood,
      tenantName: r.tenantName,
      landlordName: r.landlordName,
      monthlyRent: r.monthlyRent,
      commissionAmount: deal?.commissionAmount?.toString() ?? null,
      createdAt: r.updatedAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }));
  const distribution: Record<string, number> = {};
  for (const row of withCommission) {
    distribution[row.status] = (distribution[row.status] ?? 0) + 1;
  }
  return { distribution, total: withCommission.length, rows: withCommission };
}

function toAuditEvents(rows: Awaited<ReturnType<typeof recentAuditEvents>>): AuditEvent[] {
  return rows.map((r) => ({
    id: r.id,
    eventType: r.eventType,
    actorPartyId: r.actorPartyId,
    actorName: r.actorName,
    actorRole: null,
    subjectRef: r.subjectRef,
    payload: r.payload,
    occurredAt: r.occurredAt.toISOString(),
  }));
}

async function resolveReconciliation(): Promise<Reconciliation> {
  // P-1: ledger and custodian balances are the most sensitive figures the
  // product serves. Admin-only at the HTTP route; now also in-process.
  await requireAdminCaller();
  const history = await recentReconciliationChecks();
  const checks: ReconciliationCheck[] = history.map((c) => ({
    id: c.id,
    runAt: c.runAt.toISOString(),
    ledgerBalance: c.ledgerBalance.toString(),
    pspBalance: c.pspBalance.toString(),
    isReconciled: c.isReconciled,
    discrepancyNote: c.discrepancyNote,
  }));
  return {
    latest: checks[0] ?? null,
    internallyConsistent: await everyPostingBalances(),
    history: checks,
  };
}

// ── admin finance operations console (Phase 2) ─────────────────────────────

/** Admin gate for the finance console reads - same rule the HTTP guards run. */
async function requireAdminCaller() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  return caller;
}

async function resolveFinanceOperations(): Promise<FinanceOperations> {
  await requireAdminCaller();
  const overview = await (await import('@/server/finance/overview')).financeOverview();
  const ops = await import('@/server/finance/operations');
  const [duplicates, refundRecords, pendingDeals, blockedPayouts, auditTail] = await Promise.all([
    ops.unresolvedDuplicatePayments(),
    ops.refundRecordRows(),
    ops.pendingMoneyDeals(),
    ops.blockedPayouts(),
    ops.financeAuditTail(),
  ]);
  return jsonSafeOps({ overview, duplicates, refundRecords, pendingDeals, blockedPayouts, auditTail });
}

/** BigInt→string + Date→ISO, recursively (same wire contract as jsonSafe). */
function jsonSafeOps<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = walk(val);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

async function resolveProviderStatements(): Promise<ProviderStatementRow[]> {
  await requireAdminCaller();
  const { listProviderStatements } = await import('@/server/finance/provider-statement');
  return listProviderStatements();
}

async function resolveProviderStatementDetail(id: string): Promise<ProviderStatementDetail> {
  await requireAdminCaller();
  const { providerStatementDetail } = await import('@/server/finance/provider-statement');
  return providerStatementDetail(id);
}

async function resolveConfigVersions(key: string): Promise<ConfigVersion[]> {
  // P-1: configuration history (what changed, when, by whom) is an admin
  // read - same rule as the /v1/ops/config HTTP route that serves the same
  // console.
  await requireAdminCaller();
  const param = await db.configParameter.findUnique({ where: { key }, include: { versions: true } });
  if (!param) return [];
  return param.versions.map((v) => ({
    id: v.id,
    parameterId: v.parameterId,
    value: v.value,
    effectiveFrom: v.effectiveFrom.toISOString(),
    createdByPartyId: v.createdByPartyId,
    createdAt: v.createdAt.toISOString(),
  }));
}

async function resolveCommissionRates() {
  // P-1: the effective-dated commission history is admin console data
  // (the config page renders it). Same rule as /v1/ops/config over HTTP.
  await requireAdminCaller();
  const rows = await db.commissionRateVersion.findMany({ orderBy: { effectiveFrom: 'desc' } });
  return rows.map((r) => ({ id: r.id, rateBp: r.rateBpOfMonth, effectiveFrom: r.effectiveFrom.toISOString() }));
}

// ── landlord onboarding KYC (consolidated round) ────────────────────────────

/** The caller's terms status + latest application (lister/admin). */
async function resolveLandlordKycStatus() {
  const caller = await requireCaller();
  if (caller.role !== 'lister' && caller.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  }
  const { kycStatusForParty } = await import('@/server/kyc');
  return kycStatusForParty(caller.partyId);
}

/** The caller's onboarding-terms record (lister/admin). */
async function resolveLandlordTermsStatus() {
  const caller = await requireCaller();
  if (caller.role !== 'lister' && caller.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'landlord surface');
  }
  const { getLandlordTermsStatus } = await import('@/server/kyc');
  return getLandlordTermsStatus(caller.partyId);
}

/** The review queue (admin only — enforced here like the API guards would). */
async function resolveAdminKycQueue() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const { adminKycQueue } = await import('@/server/kyc');
  const queue = await adminKycQueue();
  return {
    total: queue.length,
    rows: queue.map(({ row, flags }) => ({
      id: row.id,
      submittedAt: row.submittedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      applicant: {
        id: row.party.id,
        displayName: row.party.displayName,
        primaryPhone: row.party.primaryPhone,
        status: row.party.status,
        createdAt: row.party.createdAt.toISOString(),
      },
      legalName: row.legalName,
      idDocumentType: row.idDocumentType,
      relationship: row.relationship,
      identityState: row.identityState,
      authorityState: row.authorityState,
      payoutState: row.payoutState,
      flags,
    })),
  };
}

/** One application's full review record (admin only). */
async function resolveAdminKycDetail(submissionId: string) {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const { adminKycDetail } = await import('@/server/kyc');
  // The service returns the shared review shape (ISO strings, evidence ids,
  // no URLs) — identical to what the API route and the page consume.
  return adminKycDetail(submissionId);
}

// ── roommate reads (additive feature) ──────────────────────────────────────

/** The public discovery feed. Filters narrow; the service enforces state. */
async function resolveRoommateDiscovery(sp: URLSearchParams) {
  const filters: RoommateDiscoveryFilters = {};
  const postType = sp.get('postType');
  if (postType === 'offering_room' || postType === 'seeking_room') filters.postType = postType;
  const neighbourhoodId = sp.get('neighbourhoodId');
  if (neighbourhoodId) filters.neighbourhoodId = neighbourhoodId;
  const roomType = sp.get('roomType');
  if (roomType === 'private_room' || roomType === 'shared_room') filters.roomType = roomType;
  const genderPreference = sp.get('genderPreference');
  if (genderPreference === 'any' || genderPreference === 'female' || genderPreference === 'male') {
    filters.genderPreference = genderPreference;
  }
  const maxContribution = sp.get('maxContribution');
  if (maxContribution && /^[0-9]+$/.test(maxContribution)) filters.maxContribution = BigInt(maxContribution);
  const q = sp.get('q');
  if (q) filters.q = q;
  const sort = sp.get('sort');
  if (sort === 'newest' || sort === 'contribution_asc') filters.sort = sort;
  const offset = sp.get('offset');
  if (offset) filters.offset = Math.max(0, parseInt(offset, 10) || 0);
  return roommateDiscovery(filters);
}

/** One post with the caller's viewer relationship. Public for published
 * posts; other states are the owner's and admins' (404 for strangers). */
async function resolveRoommateDetail(postId: string) {
  const session = await resolveSession();
  return roommateDetailForViewer(postId, session);
}

/** The poster's own posts, every state (owner only - it is "mine"). */
async function resolveMyRoommatePosts() {
  const caller = await requireCaller();
  return { posts: await myRoommatePosts(caller.partyId) };
}

/** Both halves of the caller's enquiry ledger. */
async function resolveMyRoommateInterests() {
  const caller = await requireCaller();
  return myRoommateInterests(caller.partyId);
}

/** The moderation queue (admin only - same rule the HTTP route enforces). */
async function resolveAdminRoommateQueue() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  return adminRoommateQueue();
}

/** The suspicious-post reports (admin only, same rule). */
async function resolveAdminRoommateReports() {
  const caller = await requireCaller();
  if (caller.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'admin surface');
  const { adminRoommateReports } = await import('@/server/roommate');
  return { reports: await adminRoommateReports() };
}

// ── the dispatcher ───────────────────────────────────────────────────────

type Resolver = () => Promise<unknown>;

/**
 * Resolves an API path in-process. Route ORDER MATTERS: `/v1/listings/mine`
 * must be tried before `/v1/listings/:id`, or "mine" would be read as an id.
 */
function resolverFor(path: string, authenticated: boolean): Resolver {
  const u = new URL(path, 'http://in-process');
  const parts = u.pathname.split('/').filter(Boolean); // ['v1', ...]

  // public reads
  if (parts[1] === 'listings' && parts.length === 2) return () => resolveListingsSearch(u.searchParams);
  if (parts[1] === 'listings' && parts[2] === 'mine') return () => resolveMyListings();
  // saved must precede /:id - same ordering rule as /mine above.
  if (parts[1] === 'listings' && parts[2] === 'saved') return () => resolveSavedListings();
  if (parts[1] === 'listings' && parts.length === 3) return () => resolveListingDetail(parts[2]);
  if (parts[1] === 'listings' && parts[3] === 'agreement') return () => resolvePresentedTerms(parts[2]);
  if (parts[1] === 'listings' && parts[3] === 'photos' && parts.length === 4) return () => resolveListingPhotos(parts[2]);
  if (parts[1] === 'neighbourhoods') return () => resolveNeighbourhoods();
  if (parts[1] === 'commission-rate') return () => resolveCommissionRate();

  // ── roommate, PUBLIC reads (additive feature) ──
  if (parts[1] === 'roommate' && parts[2] === 'posts' && parts.length === 3) {
    return () => resolveRoommateDiscovery(u.searchParams);
  }
  if (parts[1] === 'roommate' && parts[2] === 'posts' && parts.length === 4) {
    // "mine" shares the /posts/:id shape - the static segment wins, exactly
    // the rule /listings/mine established, and the authenticated gate still
    // applies before the resolver runs.
    if (parts[3] === 'mine') {
      if (!authenticated) return () => { throw unauthenticated(); };
      return () => resolveMyRoommatePosts();
    }
    // The detail resolver applies the viewer rules itself: published is
    // public, other states belong to the owner and admins (strangers get
    // the same 404 a missing post gives).
    return () => resolveRoommateDetail(parts[3]);
  }

  // authenticated reads
  if (!authenticated) return () => { throw unauthenticated(); };

  // ── roommate, AUTHENTICATED reads ──
  if (parts[1] === 'roommate' && parts[2] === 'interests' && parts[3] === 'mine') {
    return () => resolveMyRoommateInterests();
  }
  if (parts[1] === 'admin' && parts[2] === 'roommate' && parts[3] === 'queue') {
    return () => resolveAdminRoommateQueue();
  }
  if (parts[1] === 'admin' && parts[2] === 'roommate' && parts[3] === 'reports') {
    return () => resolveAdminRoommateReports();
  }
  if (parts[1] === 'viewings' && parts[2] === 'mine') return () => resolveMyViewings();
  if (parts[1] === 'viewings' && parts[2] === 'assigned' && parts[3] === 'me') return () => resolveAssignedViewings();
  if (parts[1] === 'viewings' && parts[2] === 'dispatch-queue') return () => resolveDispatchQueue();
  if (parts[1] === 'viewings' && parts[2] === 'for-lister') return () => resolveListerViewings();
  // TASK 7-b (additive): filtered evidence lookup - must precede the
  // unfiltered introductions route below.
  if (parts[1] === 'viewings' && parts[2] === 'introductions' && hasIntroductionFilters(u.searchParams)) {
    return () => resolveIntroductionsFiltered(u.searchParams);
  }
  if (parts[1] === 'viewings' && parts[2] === 'introductions') return () => resolveIntroductions();
  if (parts[1] === 'viewings' && parts.length === 3) return () => resolveViewingDetail(parts[2]);
  if (parts[1] === 'identity' && parts[2] === 'me') return () => resolveIdentityMe();
  if (parts[1] === 'activity' && parts[2] === 'mine') return () => resolveActivityMine();
  if (parts[1] === 'deals' && parts.length === 2) return () => resolvePartyDeals();
  if (parts[1] === 'deals' && parts.length === 3) return () => resolveDealDetail(parts[2]);
  if (parts[1] === 'landlord' && parts[2] === 'financials') return () => resolveLandlordFinancials();
  // Task 10-b (additive): the mandate flow's reads. The decision POST is a
  // mutation and belongs to its route handler (which calls the service
  // directly), never to this GET-only dispatcher.
  if (parts[1] === 'landlord' && parts[2] === 'mandates') return () => resolveLandlordMandates();
  // Landlord onboarding KYC (GET reads; mutations are route handlers).
  if (parts[1] === 'landlord' && parts[2] === 'terms') return () => resolveLandlordTermsStatus();
  if (parts[1] === 'landlord' && parts[2] === 'kyc' && parts.length === 3) {
    return () => resolveLandlordKycStatus();
  }
  if (parts[1] === 'admin' && parts[2] === 'kyc' && parts.length === 3) return () => resolveAdminKycQueue();
  if (parts[1] === 'admin' && parts[2] === 'kyc' && parts.length === 4) {
    return () => resolveAdminKycDetail(parts[3]);
  }
  if (parts[1] === 'admin' && parts[2] === 'mandates') return () => resolveAdminMandates(u.searchParams);
  if (parts[1] === 'admin' && parts[2] === 'launch-gate') return () => resolveLaunchGate();
  if (parts[1] === 'admin' && parts[2] === 'verification-queue') return () => resolveVerificationQueue();
  if (parts[1] === 'admin' && parts[2] === 'users' && parts.length === 4) {
    return () => resolveAdminPartyDetail(parts[3]);
  }
  if (parts[1] === 'admin' && parts[2] === 'users') return () => resolveAdminUsers(u.searchParams);
  if (parts[1] === 'ops' && parts[2] === 'neighbourhoods') return () => resolveOpsNeighbourhoods();
  // Task 16: who dispatch can send - the reassign control's select data.
  if (parts[1] === 'ops' && parts[2] === 'officers') return () => resolveOpsOfficers();
  // TASK 7-b (additive): the deal queue's "Show only" filter passes ?status=
  // - must precede the unfiltered admin deals route below. The distribution
  // stays whole (it is the shape of the whole book); only the rows narrow.
  if (parts[1] === 'admin' && parts[2] === 'deals' && u.searchParams.has('status')) {
    return async () => {
      const status = u.searchParams.get('status') ?? '';
      const states = await resolveDealStates();
      const rows = states.rows.filter((r) => r.status === status);
      return { ...states, total: rows.length, rows };
    };
  }
  if (parts[1] === 'admin' && parts[2] === 'deals') return () => resolveDealStates();
  if (parts[1] === 'admin' && parts[2] === 'reconciliation') return () => resolveReconciliation();
  // Phase 2 finance console reads (admin-gated; mutations are HTTP routes).
  if (parts[1] === 'admin' && parts[2] === 'finance' && parts[3] === 'operations') {
    return () => resolveFinanceOperations();
  }
  if (parts[1] === 'admin' && parts[2] === 'finance' && parts[3] === 'provider-statements' && parts.length === 5) {
    return () => resolveProviderStatementDetail(parts[4]);
  }
  if (parts[1] === 'admin' && parts[2] === 'finance' && parts[3] === 'provider-statements') {
    return () => resolveProviderStatements();
  }
  if (parts[1] === 'admin' && parts[2] === 'audit' && parts.length === 4) {
    // P-1: the audit trail (every actor, action and payload across the
    // product) is admin-only - the HTTP routes already gate it; the
    // in-process reads now carry the same rule.
    return async () => {
      await requireAdminCaller();
      return toAuditEvents(await recentAuditEvents(50)).filter((e) => e.subjectRef === parts[3]);
    };
  }
  if (parts[1] === 'admin' && parts[2] === 'audit') {
    return async () => {
      await requireAdminCaller();
      return toAuditEvents(await recentAuditEvents(100));
    };
  }
  if (parts[1] === 'admin' && parts[2] === 'commission-rates') return () => resolveCommissionRates();
  if (parts[1] === 'admin' && parts[2] === 'config' && parts[4] === 'versions') return () => resolveConfigVersions(parts[3]);

  throw new ApiError(404, 'UNKNOWN_PATH', `no in-process resolver for GET ${path}`);
}

/**
 * An unauthenticated GET against the public API. The marketplace is
 * browsable without an account (Decision 3).
 */
export async function apiGet<T>(path: string, _opts: { revalidate?: number } = {}): Promise<T> {
  return resolverFor(path, false)() as Promise<T>;
}

/**
 * Authenticated GET, in-process. Runs the role check here that the API's
 * guards would run - same rules, one implementation.
 *
 * MUTATIONS DO NOT BELONG HERE: any POST/PUT goes through `postJson()`
 * from '@/lib/client' in a CLIENT component, over real HTTP to /api/v1 -
 * this module is server-only (it imports the database), and every state
 * change must cross an API boundary.
 */
export async function api<T>(path: string, init?: { method?: string; body?: Record<string, unknown> }): Promise<T> {
  const method = init?.method ?? 'GET';
  if (method !== 'GET') {
    throw new ApiError(
      500,
      'MUTATION_NOT_ALLOWED',
      'server-side mutations must go through /api/v1 route handlers via postJson()',
    );
  }
  return resolverFor(path, true)() as Promise<T>;
}

// ── session helpers re-exported for pages ────────────────────────────────

export { resolveSession };
export async function requirePortalRole(allowed: readonly string[], returnTo?: string) {
  const session = await resolveSession();
  if (!session) redirect(returnTo ? `/login?next=${encodeURIComponent(returnTo)}` : '/login');
  else if (!allowed.includes(session.role)) redirect('/login');
  return session;
}
