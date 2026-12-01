'use client';

/**
 * The interest panel on a roommate post - the entire contact surface, and
 * deliberately the ONLY one: expressing interest, withdrawing it, reading
 * the owner's reply, and reporting the post.
 *
 * ── What contact means here ──
 * An enquiry is a message the owner reads in their portal, with your DISPLAY
 * NAME and nothing else. No phone number leaves your profile through it,
 * because none is carried. The owner may reply once; the thread stays
 * readable in both portals. This is not chat and does not pretend to be.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { postJson, ClientApiError } from '@/lib/client';
import { ApiAlert, Status } from '@/app/ui';

export interface InterestPanelProps {
  postId: string;
  postState: string;
  signedIn: boolean;
  isOwner: boolean;
  viewerRole: string | null;
  myInterest: {
    state: 'open' | 'withdrawn' | 'closed_by_owner';
    message: string;
    ownerReply: string | null;
  } | null;
}

const INTEREST_LABEL: Record<string, string> = {
  open: 'Interest sent - waiting for the owner',
  withdrawn: 'You withdrew your interest',
  closed_by_owner: 'The owner closed this enquiry',
};

export function InterestPanel(props: InterestPanelProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('scam_or_fraud');
  const [reportDetails, setReportDetails] = useState('');

  async function express(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setDone(null);
    const message = String(new FormData(e.currentTarget).get('message') ?? '').trim();
    if (message.length < 10) {
      setError({ message: 'Say a little more - a message of at least 10 characters gives the owner something to answer.' });
      return;
    }
    setPending(true);
    try {
      await postJson(`/roommate/posts/${props.postId}/interest`, { message });
      setDone('Your interest was sent. The owner sees your name and this message in their portal - no contact details are shared.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
      setPending(false);
    }
  }

  async function withdraw() {
    setError(null);
    setDone(null);
    setPending(true);
    try {
      await postJson(`/roommate/posts/${props.postId}/interest`, undefined, 'DELETE');
      setDone('Your interest was withdrawn.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  async function submitReport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await postJson(`/roommate/posts/${props.postId}/report`, {
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportOpen(false);
      setDone('Thank you - the post was reported. Our team reviews every report.');
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  // ── per-viewer rendering ──
  if (props.isOwner) {
    return (
      <div className="card stack">
        <h2 className="h3">This is your post</h2>
        <p className="muted">Manage your photographs, enquiries and its status from your account.</p>
        <p>
          <Link href={`/account/roommate/${props.postId}`} className="btn btn-secondary">
            Manage this post
          </Link>
        </p>
      </div>
    );
  }

  if (!props.signedIn) {
    return (
      <div className="card stack">
        <h2 className="h3">Interested in this arrangement?</h2>
        <p className="muted">
          Sign in to send an enquiry. Your phone number stays private - the
          owner sees your name and the message you write, nothing more.
        </p>
        <p>
          <Link href={`/login?next=${encodeURIComponent(`/roommates/${props.postId}`)}`} className="btn btn-primary">
            Sign in to express interest
          </Link>
        </p>
      </div>
    );
  }

  if (props.viewerRole === 'admin' || props.viewerRole === 'foo') {
    return (
      <div className="card stack">
        <h2 className="h3">Staff view</h2>
        <p className="muted">
          Staff accounts do not express interest in roommate posts.
          {props.viewerRole === 'admin' ? ' Moderation controls are in the platform center.' : ''}
        </p>
        {props.viewerRole === 'admin' ? (
          <p>
            <Link href="/platform/roommates" className="btn btn-secondary">
              Open roommate moderation
            </Link>
          </p>
        ) : null}
      </div>
    );
  }

  const canExpress = props.postState === 'published' && !props.myInterest;

  return (
    <div className="card stack">
      <h2 className="h3">Interested in this arrangement?</h2>
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      {done ? <p className="notice notice-info" role="status">{done}</p> : null}

      {props.myInterest ? (
        <div className="stack">
          <Status tone={props.myInterest.state === 'open' ? 'warn' : props.myInterest.state === 'closed_by_owner' ? 'neutral' : 'neutral'}>
            {INTEREST_LABEL[props.myInterest.state] ?? props.myInterest.state}
          </Status>
          <div>
            <p className="label">Your message</p>
            <p className="muted">{props.myInterest.message}</p>
          </div>
          {props.myInterest.ownerReply ? (
            <div>
              <p className="label">The owner replied</p>
              <p>{props.myInterest.ownerReply}</p>
            </div>
          ) : null}
          {props.myInterest.state === 'open' ? (
            <p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={withdraw} disabled={pending}>
                Withdraw my interest
              </button>
            </p>
          ) : null}
          {props.myInterest.state === 'withdrawn' ? (
            <p className="muted" style={{ fontSize: '0.9375rem' }}>
              You can express interest again while the post is live.
            </p>
          ) : null}
        </div>
      ) : canExpress ? (
        <form onSubmit={express} className="stack">
          <div className="field">
            <label className="label" htmlFor="interest-message">
              Your message to the owner
            </label>
            <textarea
              id="interest-message"
              name="message"
              className="textarea"
              rows={4}
              maxLength={1000}
              placeholder="A little about you, when you would want to move, and anything you both should agree on."
              required
            />
            <p className="hint">
              Your name and this message reach the owner. Your phone number and
              email never do.
            </p>
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? 'Sending…' : 'Express interest'}
          </button>
        </form>
      ) : props.postState !== 'published' ? null : (
        <p className="muted">This enquiry can no longer be reopened - the owner closed it.</p>
      )}

      {/* Reporting is available to any signed-in non-owner while the post is
          live; it files a moderation report, it does not take the post down
          by itself. */}
      {props.postState === 'published' ? (
        <div style={{ borderTop: '1px solid var(--border, #e5e7eb)', paddingTop: '0.75rem' }}>
          {!reportOpen ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReportOpen(true)}>
              Report this post
            </button>
          ) : (
            <form onSubmit={submitReport} className="stack">
              <div className="field">
                <label className="label" htmlFor="report-reason">
                  What is wrong with this post?
                </label>
                <select
                  id="report-reason"
                  className="select"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                >
                  <option value="scam_or_fraud">It looks like a scam or fraud</option>
                  <option value="offensive_content">Offensive content</option>
                  <option value="inaccurate_information">The information is not accurate</option>
                  <option value="already_rented">The room is already taken</option>
                  <option value="other">Something else</option>
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="report-details">
                  Details (optional)
                </label>
                <textarea
                  id="report-details"
                  className="textarea"
                  rows={3}
                  maxLength={1000}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                />
              </div>
              <div className="row" style={{ gap: '0.5rem' }}>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={pending}>
                  {pending ? 'Sending…' : 'Send report'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReportOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </div>
  );
}

function toError(err: unknown): { message: string; code?: string | null } {
  if (err instanceof ClientApiError) {
    return { message: err.message, code: err.code };
  }
  return { message: 'Could not reach House For Rent. Nothing was sent - try again in a moment.' };
}
