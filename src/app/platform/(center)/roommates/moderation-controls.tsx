'use client';

/**
 * The administrator's roommate moderation controls: approve, reject, remove,
 * and report resolution. A refusal or removal without a written note is
 * refused server-side, and the UI asks for the note up front so the decision
 * the poster reads is written at the moment it is made.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson, ClientApiError } from '@/lib/client';
import { ApiAlert } from '@/app/ui';

export function PostDecisionControls({ postId }: { postId: string }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function decide(decision: 'approve' | 'reject' | 'remove') {
    setError(null);
    setNotice(null);
    if (decision !== 'approve' && note.trim().length === 0) {
      setError({ message: 'Write the note first - the poster reads exactly this when the post is refused or removed.' });
      return;
    }
    setPending(decision);
    try {
      const result = await postJson<{ state: string }>(`/admin/roommate/${postId}/decision`, {
        decision,
        note: note.trim() || undefined,
      });
      setNotice(`Decision recorded - the post is now ${result.state.replace(/_/g, ' ')}.`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError
          ? { message: err.message, code: err.code }
          : { message: 'The decision could not be recorded. Nothing changed.' },
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="stack">
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      {notice ? <p className="notice notice-info" role="status">{notice}</p> : null}
      <div className="field">
        <label className="label" htmlFor={`note-${postId}`}>
          Review note to the poster (required to refuse or remove)
        </label>
        <textarea
          id={`note-${postId}`}
          className="textarea"
          rows={2}
          maxLength={600}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What needs to change before this can be approved, or why it is being removed."
        />
      </div>
      <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => decide('approve')} disabled={pending !== null}>
          {pending === 'approve' ? 'Publishing…' : 'Approve and publish'}
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={() => decide('reject')} disabled={pending !== null}>
          {pending === 'reject' ? 'Rejecting…' : 'Reject'}
        </button>
      </div>
    </div>
  );
}

export function RemovePublishedControl({ postId }: { postId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);

  async function remove() {
    setError(null);
    setPending(true);
    try {
      await postJson<{ state: string }>(`/admin/roommate/${postId}/decision`, {
        decision: 'remove',
        note: note.trim() || undefined,
      });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError
          ? { message: err.message, code: err.code }
          : { message: 'The removal could not be recorded. Nothing changed.' },
      );
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-danger btn-sm" onClick={() => setOpen(true)}>
        Remove this post
      </button>
    );
  }
  return (
    <div className="stack">
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      <div className="field">
        <label className="label" htmlFor={`rm-${postId}`}>
          Note to the poster (required)
        </label>
        <textarea
          id={`rm-${postId}`}
          className="textarea"
          rows={2}
          maxLength={600}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why this post is being taken down."
        />
      </div>
      <div className="row" style={{ gap: '0.5rem' }}>
        <button
          type="button"
          className="btn btn-danger btn-sm"
          onClick={remove}
          disabled={pending || note.trim().length === 0}
        >
          {pending ? 'Removing…' : 'Confirm removal'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ReportResolveControl({ reportId, state }: { reportId: string; state: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(resolution: 'dismiss' | 'actioned') {
    setError(null);
    setPending(resolution);
    try {
      await postJson(`/admin/roommate/reports/${reportId}`, { resolution });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError ? err.message : 'The resolution could not be recorded.',
      );
    } finally {
      setPending(null);
    }
  }

  if (state !== 'open') {
    return <span className="plat-pill">{state}</span>;
  }
  return (
    <div className="stack" style={{ gap: '0.35rem' }}>
      <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => resolve('dismiss')} disabled={pending !== null}>
          {pending === 'dismiss' ? '…' : 'Dismiss'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => resolve('actioned')} disabled={pending !== null}>
          {pending === 'actioned' ? '…' : 'Mark actioned'}
        </button>
      </div>
      {error ? <p className="notice notice-error" style={{ margin: 0 }}>{error}</p> : null}
    </div>
  );
}
