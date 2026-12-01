import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { currentSession } from '@/lib/session';
import { roommateDetailForViewer, type RoommateInterestRow } from '@/server/roommate';
import { ROOMMATE_TYPE_LABEL, Status, when } from '@/app/ui';
import { PhotoManager } from './photo-manager';
import { PostControls } from './post-controls';
import { EnquiryActions } from './enquiry-actions';

export const metadata = { title: 'Manage roommate post' };

type Params = Promise<{ id: string }>;

const STATE_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = {
  draft: 'neutral',
  pending_review: 'warn',
  published: 'ok',
  rejected: 'danger',
  closed: 'neutral',
  removed: 'danger',
};

/**
 * The owner's manage page: photographs, lifecycle controls, enquiries, and
 * the post's own preview. Everything here is the OWNER's view - the public
 * page remains /roommates/:id, linked, never re-implemented.
 */
export default async function ManageRoommatePostPage({ params }: { params: Params }) {
  const { id } = await params;
  const session = await currentSession();
  if (!session) notFound();

  let detail;
  try {
    detail = await roommateDetailForViewer(id, session);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
  if (!detail.viewer.isOwner) notFound();

  const post = detail.post;
  const ledger = await api<{ received: RoommateInterestRow[]; expressed: RoommateInterestRow[] }>(
    '/v1/roommate/interests/mine',
  ).catch(() => ({ received: [], expressed: [] }));
  const onThisPost = ledger.received.filter((r) => r.postId === post.id);
  const openCount = onThisPost.filter((r) => r.state === 'open').length;

  return (
    <div className="stack-lg">
      <div>
        <p className="faint" style={{ fontSize: '0.875rem', marginBottom: '0.25rem' }}>
          <Link href="/account/roommate" className="muted">
            Roommate
          </Link>
          <span aria-hidden="true"> / </span>
          <span>manage</span>
        </p>
        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="badge">{ROOMMATE_TYPE_LABEL[post.postType] ?? post.postType}</span>
          <Status tone={STATE_TONE[post.state] ?? 'neutral'}>{post.state.replace(/_/g, ' ')}</Status>
        </div>
        <h1 className="h1" style={{ marginTop: '0.5rem' }}>
          {post.title}
        </h1>
        <p className="muted">
          {post.neighbourhoodName} · {post.landmarkText}
          {post.submittedAt ? ` · sent ${when(post.submittedAt)}` : ''}
        </p>
        <p>
          <Link href={`/roommates/${post.id}`} className="btn btn-ghost btn-sm">
            View the public page →
          </Link>
        </p>
      </div>

      {post.reviewNote ? (
        <section className="card stack">
          <h2 className="h3">Review note from our team</h2>
          <p className="notice notice-warn" style={{ margin: 0 }}>
            {post.reviewNote}
          </p>
        </section>
      ) : null}

      <div className="detail-grid">
        <div className="stack-lg">
          <PhotoManager
            postId={post.id}
            postType={post.postType}
            photos={post.photos.map((p) => ({ id: p.id, mediaAssetId: p.mediaAssetId, thumbUrl: p.thumbUrl, url: p.url }))}
            state={post.state}
          />
          <EnquiryActions
            postId={post.id}
            interests={onThisPost.map((r) => ({
              id: r.id,
              state: r.state,
              message: r.message,
              ownerReply: r.ownerReply,
              createdAt: r.createdAt,
              interestedPartyName: r.interestedPartyName,
            }))}
          />
        </div>

        <div className="stack-lg">
          <PostControls
            postId={post.id}
            state={post.state}
            postType={post.postType}
            photoCount={post.photos.length}
            openEnquiryCount={openCount}
          />

          <section className="card stack">
            <h2 className="h3">The details</h2>
            <dl className="kv" style={{ gridTemplateColumns: '1fr' }}>
              <dt>You pay now</dt>
              <dd>{post.monthlyRentTotal ?? '—'}</dd>
              <dt>The new roommate pays</dt>
              <dd>{post.roommateContribution ?? '—'}</dd>
              <dt>Budget</dt>
              <dd>{post.budgetMax ?? '—'}</dd>
              <dt>Created</dt>
              <dd>{when(post.createdAt)}</dd>
              {post.publishedAt ? (
                <>
                  <dt>Published</dt>
                  <dd>{when(post.publishedAt)}</dd>
                </>
              ) : null}
              {post.reviewedAt ? (
                <>
                  <dt>Last reviewed</dt>
                  <dd>{when(post.reviewedAt)}</dd>
                </>
              ) : null}
            </dl>
            {post.state !== 'closed' && post.state !== 'removed' ? (
              <p>
                <Link href={`/account/roommate/${post.id}/edit`} className="btn btn-secondary btn-sm">
                  Edit the post
                </Link>
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
