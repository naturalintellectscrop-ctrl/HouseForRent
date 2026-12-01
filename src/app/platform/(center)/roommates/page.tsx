import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api';
import type { AdminRoommateQueue, RoommateReportRow } from '@/server/roommate';
import { DegradedPanel, PlatPageHead, SectionCard, fmtUGX } from '../data';
import { ROOMMATE_TYPE_LABEL, ROOMMATE_ROOM_TYPE_LABEL, when } from '@/app/ui';
import { MediaImage } from '@/app/media-image';
import { PostDecisionControls, ReportResolveControl } from './moderation-controls';

export const metadata = { title: 'Roommate review' };

export const dynamic = 'force-dynamic';

/**
 * Roommate moderation: the review queue (submitted posts awaiting a
 * decision), the open suspicious-post reports, and the recent decisions for
 * context. Admin-only - the layout is the convenience gate; the API routes
 * behind these controls are the boundary.
 */
export default async function PlatformRoommatePage() {
  let queue: AdminRoommateQueue;
  let reportRows: RoommateReportRow[];
  try {
    const [q, r] = await Promise.all([
      api<AdminRoommateQueue>('/v1/admin/roommate/queue'),
      api<{ reports: RoommateReportRow[] }>('/v1/admin/roommate/reports'),
    ]);
    queue = q;
    reportRows = r.reports;
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) throw e;
    return (
      <>
        <PlatPageHead eyebrow="Moderation" title="Roommate review" lede="Review queue unavailable." />
        <DegradedPanel title="Roommate review unavailable" />
      </>
    );
  }

  const openReports = reportRows.filter((r) => r.state === 'open');
  const handledReports = reportRows.filter((r) => r.state !== 'open');

  return (
    <div className="stack-lg">
      <PlatPageHead
        eyebrow="Moderation"
        title="Roommate review"
        lede="Peer housing posts awaiting a decision, and the reports people filed. Approving publishes; refusing and removing carry the note you write."
        context={
          <span className="plat-count">{queue.pending.length} pending · {queue.openReportCount} open reports</span>
        }
      />

      {/* ── the queue ─────────────────────────────────────────────────── */}
      <section className="stack-lg">
        <h2 className="h2">Awaiting review ({queue.pending.length})</h2>
        {queue.pending.length === 0 ? (
          <div className="card plat-section">
            <p className="muted" style={{ margin: 0 }}>
              Nothing is waiting. Submitted posts appear here the moment a
              member sends one.
            </p>
          </div>
        ) : (
          queue.pending.map((post) => (
            <article key={post.id} className="card plat-section">
              <div className="plat-section-head">
                <div className="plat-section-title">
                  <span className="plat-eyebrow">{ROOMMATE_TYPE_LABEL[post.postType] ?? post.postType}</span>
                  <h2 className="h3">{post.title}</h2>
                </div>
                <div className="plat-section-side">
                  <span className="plat-count">
                    {post.photoCount} photos · {post.interestCount} enquiries
                    {post.reportCount > 0 ? ` · ${post.reportCount} reports` : ''}
                  </span>
                </div>
              </div>

              <div className="detail-grid" style={{ gap: '1.5rem' }}>
                <div className="stack">
                  {post.coverPhotoCardUrl ? (
                    <div className="photo-strip">
                      {post.photos.map((p) => (
                        <figure key={p.id} className="photo-strip-item">
                          <MediaImage src={p.thumbUrl} alt="" />
                        </figure>
                      ))}
                    </div>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      No photographs attached.
                    </p>
                  )}
                  <dl className="kv" style={{ gridTemplateColumns: '1fr' }}>
                    <dt>Posted by</dt>
                    <dd>{post.posterDisplayName}</dd>
                    <dt>Where</dt>
                    <dd>
                      {post.neighbourhoodName} · {post.landmarkText}
                    </dd>
                    {post.monthlyRentTotal ? (
                      <>
                        <dt>You pay now</dt>
                        <dd>{fmtUGX(BigInt(post.monthlyRentTotal))}</dd>
                      </>
                    ) : null}
                    {post.roommateContribution ? (
                      <>
                        <dt>New roommate pays</dt>
                        <dd>{fmtUGX(BigInt(post.roommateContribution))}</dd>
                      </>
                    ) : null}
                    {post.budgetMax ? (
                      <>
                        <dt>Budget</dt>
                        <dd>{fmtUGX(BigInt(post.budgetMax))}</dd>
                      </>
                    ) : null}
                    {post.roomType ? (
                      <>
                        <dt>Room</dt>
                        <dd>{ROOMMATE_ROOM_TYPE_LABEL[post.roomType] ?? post.roomType}</dd>
                      </>
                    ) : null}
                    <dt>Landlord permission</dt>
                    <dd>
                      {post.landlordPermission === 'confirmed'
                        ? 'Poster says confirmed (self-reported)'
                        : post.landlordPermission === 'not_confirmed'
                          ? 'Poster says not confirmed'
                          : '—'}
                    </dd>
                    <dt>Submitted</dt>
                    <dd>{post.submittedAt ? when(post.submittedAt) : '—'}</dd>
                  </dl>
                  <div>
                    <p className="label" style={{ marginBottom: '0.25rem' }}>Description</p>
                    <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{post.descriptionText}</p>
                  </div>
                  {post.houseRulesText ? (
                    <div>
                      <p className="label" style={{ marginBottom: '0.25rem' }}>Comment / house rules</p>
                      <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{post.houseRulesText}</p>
                    </div>
                  ) : null}
                </div>

                <div className="stack">
                  <PostDecisionControls postId={post.id} />
                  <p>
                    <Link href={`/roommates/${post.id}`} className="btn btn-ghost btn-sm">
                      Open the member view →
                    </Link>
                  </p>
                </div>
              </div>
            </article>
          ))
        )}
      </section>

      {/* ── reports ───────────────────────────────────────────────────── */}
      <SectionCard title="Reports" eyebrow="Community" count={openReports.length}>
        {reportRows.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No reports have been filed.
          </p>
        ) : (
          <div className="plat-table-wrap">
            <table className="plat-table">
              <thead>
                <tr>
                  <th scope="col">Post</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Details</th>
                  <th scope="col">Reporter</th>
                  <th scope="col">Filed</th>
                  <th scope="col">Resolution</th>
                </tr>
              </thead>
              <tbody>
                {openReports.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="plat-table-main">
                        <Link href={`/roommates/${r.postId}`} className="plat-name">
                          {r.postTitle}
                        </Link>
                        <span className="plat-sub">state: {r.postState.replace(/_/g, ' ')}</span>
                      </span>
                    </td>
                    <td>{r.reason.replace(/_/g, ' ')}</td>
                    <td className="plat-table-muted">{r.details ?? '—'}</td>
                    <td>{r.reporterName}</td>
                    <td className="is-num plat-table-muted">{when(r.createdAt)}</td>
                    <td>
                      <ReportResolveControl reportId={r.id} state={r.state} />
                    </td>
                  </tr>
                ))}
                {handledReports.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="plat-table-main">
                        <Link href={`/roommates/${r.postId}`} className="plat-name">
                          {r.postTitle}
                        </Link>
                        <span className="plat-sub">state: {r.postState.replace(/_/g, ' ')}</span>
                      </span>
                    </td>
                    <td>{r.reason.replace(/_/g, ' ')}</td>
                    <td className="plat-table-muted">{r.details ?? '—'}</td>
                    <td>{r.reporterName}</td>
                    <td className="is-num plat-table-muted">{when(r.createdAt)}</td>
                    <td>
                      <span className="plat-pill">{r.state}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* ── recent decisions ──────────────────────────────────────────── */}
      <SectionCard title="Recent decisions" eyebrow="Trail" count={queue.recentDecisions.length}>
        {queue.recentDecisions.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No decisions recorded yet.
          </p>
        ) : (
          <ul className="plat-kv">
            {queue.recentDecisions.map((d) => (
              <li key={d.id}>
                <span>
                  <Link href={`/roommates/${d.id}`} className="plat-name">
                    {d.title}
                  </Link>
                  {d.reviewNote ? <span className="plat-sub"> — {d.reviewNote}</span> : null}
                </span>
                <strong>
                  <span className={`plat-pill ${d.state === 'published' ? 'plat-pill-ok' : ''}`}>
                    {d.state.replace(/_/g, ' ')}
                  </span>
                </strong>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <p className="muted" style={{ fontSize: '0.875rem' }}>
        A live post is taken down from its public page: open it from a report
        row above and use Remove - the control sits there because removal
        should happen while the post, its reports and its context are all in
        view.
      </p>
    </div>
  );
}
