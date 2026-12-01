import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { currentSession } from '@/lib/session';
import { roommateDetailForViewer, type RoommateDetailResult } from '@/server/roommate';
import { pageMetadata } from '@/lib/seo';
import {
  FURNISHED_LABEL,
  ROOMMATE_GENDER_LABEL,
  ROOMMATE_ROOM_TYPE_LABEL,
  ROOMMATE_TYPE_LABEL,
  onDay,
  shillings,
} from '@/app/ui';
import { RoommateGallery } from './roommate-gallery';
import { InterestPanel } from './interest-panel';
import { RemovePublishedControl } from '../../../platform/(center)/roommates/moderation-controls';

/* The post is rendered from its live record; owner/admin views change. */
export const dynamic = 'force-dynamic';

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  // Public metadata describes the ROOMMATE page, never a specific unreviewed
  // post - an unpublished post 404s here exactly as it does when rendered.
  return pageMetadata({
    title: 'Roommate post - House For Rent',
    description:
      'A roommate post on House For Rent: shared accommodation written by the person who lives there, reviewed before publication.',
    path: `/roommates/${id}`,
  });
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

/**
 * One roommate post.
 *
 * ── What the page will not do ──
 * It does not soften the honesty rules. The landlord-permission line renders
 * as the POSTER'S CLAIM (self-reported), never as a platform check. Contact
 * happens only through the interest panel - no phone number is ever rendered
 * here, including the owner's. An unpublished post gives a stranger the same
 * 404 a missing post gives (no existence leak).
 */
export default async function RoommateDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const session = await currentSession();

  let result: RoommateDetailResult;
  try {
    result = await roommateDetailForViewer(id, session);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }

  const { post, viewer } = result;
  const isOffer = post.postType === 'offering_room';

  return (
    <div className="page section" style={{ paddingBottom: '4rem' }}>
      <div className="stack-lg">
        <nav aria-label="Breadcrumb" className="faint" style={{ fontSize: '0.875rem' }}>
          <Link href="/roommates" className="muted">
            Need a roommate
          </Link>
          <span aria-hidden="true"> / </span>
          <span>{ROOMMATE_TYPE_LABEL[post.postType]}</span>
        </nav>

        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={isOffer ? 'badge badge-ok' : 'badge'}>
            {ROOMMATE_TYPE_LABEL[post.postType] ?? post.postType}
          </span>
          {post.roomType ? (
            <span className="badge">{ROOMMATE_ROOM_TYPE_LABEL[post.roomType] ?? post.roomType}</span>
          ) : null}
          {viewer.isAdmin && post.state !== 'published' ? (
            <span className="badge badge-warn">{post.state.replace(/_/g, ' ')} (not public)</span>
          ) : null}
          {viewer.isOwner && post.state !== 'published' ? (
            <span className="badge badge-warn">{post.state.replace(/_/g, ' ')} - not public yet</span>
          ) : null}
        </div>

        <div>
          <h1 className="h1">{post.title}</h1>
          <p className="lede muted">
            {post.neighbourhoodName} · {post.landmarkText}
          </p>
          {post.publishedAt ? (
            <p className="faint" style={{ fontSize: '0.875rem' }}>
              Published {onDay(post.publishedAt)} · posted by {post.posterDisplayName}
            </p>
          ) : (
            <p className="faint" style={{ fontSize: '0.875rem' }}>
              Posted by {post.posterDisplayName}
            </p>
          )}
        </div>

        <div className="detail-grid">
          <div className="stack-lg">
            <RoommateGallery photos={post.photos} altBase={post.title} />

            <section className="card stack">
              <h2 className="h3">About this arrangement</h2>
              <p style={{ whiteSpace: 'pre-wrap' }}>{post.descriptionText}</p>
            </section>

            <section className="card stack">
              <h2 className="h3">The facts</h2>
              <dl className="kv" style={{ gridTemplateColumns: "1fr" }}>
                {isOffer ? (
                  <>
                    <Fact label="The occupant pays" value={post.monthlyRentTotal ? shillings(post.monthlyRentTotal) : 'Not stated'} />
                    <Fact
                      label="Asked contribution"
                      value={post.roommateContribution ? `${shillings(post.roommateContribution)} / month` : 'Not stated'}
                    />
                    {post.utilitiesIncluded !== null ? (
                      <Fact label="Utilities" value={post.utilitiesIncluded ? 'Included in the contribution' : 'Paid separately'} />
                    ) : null}
                    <Fact label="Deposit / upfront" value={post.depositAmount ? shillings(post.depositAmount) : 'None stated'} />
                    <Fact label="Bedrooms in the unit" value={post.bedroomsTotal ?? 'Not stated'} />
                    {post.billsNote ? <Fact label="Bills note" value={post.billsNote} /> : null}
                    {post.landlordPermission ? (
                      <Fact
                        label="Landlord permission"
                        value={
                          post.landlordPermission === 'confirmed' ? (
                            <span>
                              The poster says the property owner has permitted an additional
                              occupant. <strong>This is their statement, not a platform check.</strong>
                            </span>
                          ) : (
                            'The poster has not confirmed permission with the property owner yet.'
                          )
                        }
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    <Fact label="Budget" value={post.budgetMax ? `Up to ${shillings(post.budgetMax)} / month` : 'Not stated'} />
                    {post.desiredMoveInDate ? <Fact label="Wants to move" value={onDay(post.desiredMoveInDate)} /> : null}
                  </>
                )}
                {post.furnished ? <Fact label="Furnishing" value={FURNISHED_LABEL[post.furnished] ?? post.furnished} /> : null}
                <Fact label="Roommate welcome" value={ROOMMATE_GENDER_LABEL[post.genderPreference] ?? post.genderPreference} />
                {post.occupantAge !== null ? <Fact label="Current occupant age" value={post.occupantAge} /> : null}
                {post.occupantGender && post.occupantGender !== 'prefer_not_say' ? (
                  <Fact label="Current occupant" value={post.occupantGender === 'female' ? 'Female' : 'Male'} />
                ) : null}
                {post.ageMinPreferred !== null || post.ageMaxPreferred !== null ? (
                  <Fact
                    label="Preferred age"
                    value={
                      post.ageMinPreferred !== null && post.ageMaxPreferred !== null
                        ? `${post.ageMinPreferred} - ${post.ageMaxPreferred}`
                        : post.ageMinPreferred !== null
                          ? `${post.ageMinPreferred} or older`
                          : `Up to ${post.ageMaxPreferred}`
                    }
                  />
                ) : null}
                {post.availableFrom ? <Fact label="Available from" value={onDay(post.availableFrom)} /> : null}
                {post.minStayMonths !== null || post.maxStayMonths !== null ? (
                  <Fact
                    label="Stay"
                    value={
                      post.minStayMonths !== null && post.maxStayMonths !== null
                        ? `${post.minStayMonths} - ${post.maxStayMonths} months`
                        : post.minStayMonths !== null
                          ? `At least ${post.minStayMonths} months`
                          : `Up to ${post.maxStayMonths} months`
                    }
                  />
                ) : null}
                {post.smokingOk !== null ? <Fact label="Smoking" value={post.smokingOk ? 'Allowed' : 'Not allowed'} /> : null}
                {post.petsOk !== null ? <Fact label="Pets" value={post.petsOk ? 'Allowed' : 'Not allowed'} /> : null}
                {post.couplesOk !== null ? <Fact label="Couples" value={post.couplesOk ? 'Welcome' : 'Not this time'} /> : null}
              </dl>
            </section>

            {post.sharedFacilitiesText ? (
              <section className="card stack">
                <h2 className="h3">Other rooms &amp; shared facilities</h2>
                <p style={{ whiteSpace: 'pre-wrap' }}>{post.sharedFacilitiesText}</p>
              </section>
            ) : null}

            {post.houseRulesText ? (
              <section className="card stack">
                <h2 className="h3">Comment / house rules</h2>
                <p style={{ whiteSpace: 'pre-wrap' }}>{post.houseRulesText}</p>
              </section>
            ) : null}

            {/* Rejected / removed posts carry the reviewer's note for their
                owner - visible here, in context, where the poster lands. */}
            {viewer.isOwner && post.reviewNote ? (
              <section className="card stack">
                <h2 className="h3">Review note from our team</h2>
                <p className="notice notice-warn" style={{ margin: 0 }}>
                  {post.reviewNote}
                </p>
              </section>
            ) : null}
          </div>

          <aside>
            {viewer.isAdmin && post.state === 'published' ? (
              <div className="card stack">
                <h2 className="h3">Moderation</h2>
                <p className="muted" style={{ fontSize: '0.9375rem', margin: 0 }}>
                  This post is live. Removing it requires a note to the poster.
                </p>
                <RemovePublishedControl postId={post.id} />
                {viewer.openReportCount > 0 ? (
                  <p className="hint" style={{ margin: 0 }}>
                    {viewer.openReportCount} open {viewer.openReportCount === 1 ? 'report' : 'reports'} on this post.
                  </p>
                ) : null}
                <p>
                  <Link href="/platform/roommates" className="btn btn-ghost btn-sm">
                    Review queue
                  </Link>
                </p>
              </div>
            ) : null}
            <InterestPanel
              postId={post.id}
              postState={post.state}
              signedIn={!!session}
              isOwner={viewer.isOwner}
              viewerRole={session?.role ?? null}
              myInterest={viewer.myInterest}
            />
          </aside>
        </div>
      </div>
    </div>
  );
}
