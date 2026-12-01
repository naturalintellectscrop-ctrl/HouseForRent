'use client';

/**
 * The owner's lifecycle controls - submit for review, close, delete - with
 * the confirmation gates the actions deserve. Each button posts to its real
 * API route and renders the API's own refusal when the server disagrees;
 * nothing here assumes success it did not receive.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson, ClientApiError } from '@/lib/client';
import { ApiAlert } from '@/app/ui';

export interface PostControlsProps {
  postId: string;
  state: string;
  postType: string;
  photoCount: number;
  openEnquiryCount: number;
}

const MIN_OFFERING = 5;

export function PostControls({ postId, state, postType, photoCount, openEnquiryCount }: PostControlsProps) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const photosShort = postType === 'offering_room' && photoCount < MIN_OFFERING;

  async function run(action: 'submit' | 'close' | 'delete') {
    setError(null);
    setNotice(null);
    setPending(action);
    try {
      if (action === 'delete') {
        await postJson(`/roommate/posts/${postId}`, undefined, 'DELETE');
        router.push('/account/roommate?deleted=1');
        router.refresh();
        return;
      }
      const result = await postJson<{ state: string }>(`/roommate/posts/${postId}/${action}`);
      setNotice(
        action === 'submit'
          ? 'Sent for review. Our team checks every post before it appears publicly.'
          : 'The post is now closed. It no longer appears in discovery.',
      );
      router.refresh();
    } catch (err) {
      if (err instanceof ClientApiError) setError({ message: err.message, code: err.code });
      else setError({ message: 'Could not reach House For Rent. Nothing changed - try again.' });
    } finally {
      setPending(null);
      setConfirmDelete(false);
    }
  }

  return (
    <section className="card stack">
      <h2 className="h3">Status &amp; actions</h2>
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      {notice ? <p className="notice notice-info" role="status">{notice}</p> : null}

      <div className="stack">
        {state === 'draft' || state === 'rejected' ? (
          photosShort ? (
            <p className="hint" style={{ margin: 0 }}>
              Submission is locked until the post carries its {MIN_OFFERING} photographs
              ({photoCount} so far).
            </p>
          ) : null
        ) : null}

        {(state === 'draft' || state === 'rejected') && !photosShort ? (
          <button type="button" className="btn btn-primary" onClick={() => run('submit')} disabled={pending !== null}>
            {pending === 'submit' ? 'Sending…' : 'Send for review'}
          </button>
        ) : null}

        {state === 'pending_review' ? (
          <p className="muted" style={{ margin: 0 }}>
            Waiting for review. You can keep editing while it waits; a decision
            applies to the post as it stands when the reviewer opens it.
          </p>
        ) : null}

        {state === 'published' ? (
          <p className="muted" style={{ margin: 0 }}>
            Live in discovery.
            {openEnquiryCount > 0
              ? ` ${openEnquiryCount} open ${openEnquiryCount === 1 ? 'enquiry' : 'enquiries'} waiting below.`
              : ''}
          </p>
        ) : null}

        {(state === 'published' || state === 'pending_review') ? (
          <button type="button" className="btn btn-secondary" onClick={() => run('close')} disabled={pending !== null}>
            {pending === 'close' ? 'Closing…' : 'Close this post'}
          </button>
        ) : null}

        {state === 'closed' || state === 'removed' ? (
          <p className="muted" style={{ margin: 0 }}>
            This post is {state === 'removed' ? 'taken down by our team' : 'closed'} and no longer appears in discovery.
          </p>
        ) : null}

        {/* Deletion: a published post is closed first (two deliberate
            steps); everything else deletes directly, with confirm. */}
        {state !== 'published' ? (
          !confirmDelete ? (
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(true)} disabled={pending !== null}>
              Delete this post
            </button>
          ) : (
            <div className="stack" style={{ gap: '0.5rem' }}>
              <p className="muted" style={{ margin: 0 }}>
                This removes the post, its photographs and its enquiry history.
                This cannot be undone.
              </p>
              <div className="row" style={{ gap: '0.5rem' }}>
                <button type="button" className="btn btn-danger" onClick={() => run('delete')} disabled={pending !== null}>
                  {pending === 'delete' ? 'Deleting…' : 'Yes, delete it'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </button>
              </div>
            </div>
          )
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            A live post is closed first - then it can be deleted.
          </p>
        )}
      </div>
    </section>
  );
}
