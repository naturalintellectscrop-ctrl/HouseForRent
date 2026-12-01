import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import type { RoommateInterestRow, RoommatePostDetail } from '@/server/roommate';
import { Empty, Icon, ROOMMATE_TYPE_LABEL, Status, shillings, when } from '@/app/ui';

export const metadata = { title: 'Roommate' };

const STATE_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = {
  draft: 'neutral',
  pending_review: 'warn',
  published: 'ok',
  rejected: 'danger',
  closed: 'neutral',
  removed: 'danger',
};

const STATE_NEXT: Record<string, string> = {
  draft: 'Add your photographs, then send it for review.',
  pending_review: 'Our team is reviewing it. Approved posts appear in roommate discovery.',
  published: 'Live in roommate discovery.',
  rejected: 'Read the review note, edit the post, and send it again.',
  closed: 'Closed by you. It can still be deleted.',
  removed: 'Taken down by our team. Read the note for what to change.',
};

/**
 * The roommate hub: my posts and my enquiries, both directions of the
 * feature in one place. The two create paths are separate buttons because
 * they are separate use cases - offering a room and looking for one share
 * nothing but the word roommate.
 */
export default async function RoommateHubPage() {
  const [mine, interests] = await Promise.all([
    api<{ posts: RoommatePostDetail[] }>('/v1/roommate/posts/mine').catch((e) => {
      if (e instanceof ApiError) return { posts: [] };
      throw e;
    }),
    api<{ expressed: RoommateInterestRow[]; received: RoommateInterestRow[] }>(
      '/v1/roommate/interests/mine',
    ).catch((e) => {
      if (e instanceof ApiError) return { expressed: [], received: [] };
      throw e;
    }),
  ]);

  const openReceived = interests.received.filter((r) => r.state === 'open');
  const decidedReceived = interests.received.filter((r) => r.state !== 'open');

  return (
    <div className="stack-lg">
      <div className="row-between" style={{ alignItems: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
        <div className="stack-sm">
          <h1 className="h1">Roommate</h1>
          <p className="lede muted" style={{ maxWidth: '36rem' }}>
            Offer the spare room in your place, or look for a room to join.
            Every post is reviewed by our team before it appears publicly.
          </p>
        </div>
        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link href="/account/roommate/new?type=offering_room" className="btn btn-primary">
            <Icon.plus size={16} />
            I have a room to share
          </Link>
          <Link href="/account/roommate/new?type=seeking_room" className="btn btn-secondary">
            <Icon.search size={16} />
            I am looking for a room
          </Link>
        </div>
      </div>

      {/* ── my posts ─────────────────────────────────────────────────── */}
      <section className="stack">
        <div className="row-between">
          <h2 className="h2">My posts</h2>
          <Link href="/roommates" className="btn btn-ghost btn-sm">
            Browse roommate posts →
          </Link>
        </div>

        {mine.posts.length === 0 ? (
          <Empty
            title="No roommate posts yet"
            action={
              <Link href="/account/roommate/new?type=offering_room" className="btn btn-secondary">
                Post about a room
              </Link>
            }
          >
            An offering post shows your place and what you ask a roommate to
            contribute; a seeking post says who you are and what you can pay.
          </Empty>
        ) : (
          <ul className="list">
            {mine.posts.map((p) => (
              <li key={p.id}>
                <Link href={`/account/roommate/${p.id}`} className="list-item">
                  <span className="stack-sm" style={{ minWidth: '16rem' }}>
                    <span className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span className="badge">{ROOMMATE_TYPE_LABEL[p.postType] ?? p.postType}</span>
                      <span className="card-title">{p.title}</span>
                    </span>
                    <span className="muted" style={{ fontSize: '0.9375rem' }}>
                      {p.neighbourhoodName} · {p.photoCount} {p.photoCount === 1 ? 'photo' : 'photos'}
                      {p.interestsCount ? ` · ${p.interestsCount} ${p.interestsCount === 1 ? 'enquiry' : 'enquiries'}` : ''}
                    </span>
                    <span className="faint" style={{ fontSize: '0.875rem' }}>
                      {STATE_NEXT[p.state] ?? ''}
                    </span>
                  </span>
                  <span className="row" style={{ gap: '0.75rem' }}>
                    {p.roommateContribution ? (
                      <span className="num">{shillings(p.roommateContribution)}</span>
                    ) : p.budgetMax ? (
                      <span className="num">{shillings(p.budgetMax)}</span>
                    ) : null}
                    <Status tone={STATE_TONE[p.state] ?? 'neutral'}>{p.state.replace(/_/g, ' ')}</Status>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── enquiries my posts received ──────────────────────────────── */}
      <section className="stack">
        <h2 className="h2">Enquiries on my posts</h2>
        {interests.received.length === 0 ? (
          <Empty title="No enquiries yet">
            When someone expresses interest in one of your posts, their message
            appears here. They see your name only - and you see theirs - no
            phone numbers are exchanged by the platform.
          </Empty>
        ) : (
          <>
            <ul className="list">
              {openReceived.map((r) => (
                <li key={r.id} className="list-item">
                  <span className="stack-sm" style={{ minWidth: '16rem' }}>
                    <span className="card-title">{r.interestedPartyName}</span>
                    <span className="muted" style={{ fontSize: '0.9375rem' }}>
                      on "{r.postTitle}"
                    </span>
                    <span style={{ fontSize: '0.9375rem' }}>{r.message}</span>
                    <span className="faint" style={{ fontSize: '0.875rem' }}>
                      {when(r.createdAt)}
                    </span>
                  </span>
                  <Link href={`/account/roommate/${r.postId}`} className="btn btn-secondary btn-sm">
                    Reply or close
                  </Link>
                </li>
              ))}
            </ul>
            {decidedReceived.length > 0 ? (
              <details>
                <summary className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                  {decidedReceived.length} handled {decidedReceived.length === 1 ? 'enquiry' : 'enquiries'}
                </summary>
                <ul className="list" style={{ marginTop: '0.75rem' }}>
                  {decidedReceived.map((r) => (
                    <li key={r.id} className="list-item">
                      <span className="stack-sm" style={{ minWidth: '16rem' }}>
                        <span className="card-title">{r.interestedPartyName}</span>
                        <span className="muted" style={{ fontSize: '0.9375rem' }}>
                          on "{r.postTitle}" · {r.message}
                        </span>
                      </span>
                      <Status tone="neutral">
                        {r.state === 'withdrawn' ? 'withdrawn by them' : 'closed by you'}
                      </Status>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </section>

      {/* ── enquiries I expressed ────────────────────────────────────── */}
      <section className="stack">
        <h2 className="h2">My enquiries</h2>
        {interests.expressed.length === 0 ? (
          <Empty
            title="No enquiries sent"
            action={
              <Link href="/roommates" className="btn btn-secondary">
                Browse roommate posts
              </Link>
            }
          >
            When you express interest in someone's post, the thread - your
            message and their reply - is kept here.
          </Empty>
        ) : (
          <ul className="list">
            {interests.expressed.map((r) => (
              <li key={r.id}>
                <Link href={`/roommates/${r.postId}`} className="list-item">
                  <span className="stack-sm" style={{ minWidth: '16rem' }}>
                    <span className="card-title">{r.postTitle}</span>
                    <span className="muted" style={{ fontSize: '0.9375rem' }}>
                      Your message: {r.message}
                    </span>
                    {r.ownerReply ? (
                      <span style={{ fontSize: '0.9375rem' }}>
                        <strong>Their reply:</strong> {r.ownerReply}
                      </span>
                    ) : null}
                    <span className="faint" style={{ fontSize: '0.875rem' }}>
                      {when(r.updatedAt)}
                    </span>
                  </span>
                  <Status tone={r.state === 'open' ? 'warn' : 'neutral'}>
                    {r.state === 'open'
                      ? r.ownerReply
                        ? 'the owner replied'
                        : 'waiting for reply'
                      : r.state === 'withdrawn'
                        ? 'withdrawn'
                        : 'closed by owner'}
                  </Status>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
