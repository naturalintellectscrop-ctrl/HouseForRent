'use client';

/**
 * The post owner's controls on a received enquiry: one reply note, and
 * close. The reply is a single note by design - this is a structured
 * enquiry, not a chat, and the UI does not decorate it into one.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson, ClientApiError } from '@/lib/client';
import { ApiAlert, Status, when } from '@/app/ui';

export interface ReceivedInterest {
  id: string;
  state: string;
  message: string;
  ownerReply: string | null;
  createdAt: string;
  /** Display name only - the platform carries no contact details across. */
  interestedPartyName: string | null;
}

export function EnquiryActions({ postId, interests }: { postId: string; interests: ReceivedInterest[] }) {
  const router = useRouter();
  const [replyOpen, setReplyOpen] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function sendReply(interestId: string) {
    setError(null);
    setNotice(null);
    setPending(interestId);
    try {
      await postJson(`/roommate/interests/${interestId}/reply`, { reply: replyText });
      setNotice('Your reply was sent. They will see it in their account.');
      setReplyOpen(null);
      setReplyText('');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError
          ? { message: err.message, code: err.code }
          : { message: 'Could not reach House For Rent. Nothing was sent.' },
      );
    } finally {
      setPending(null);
    }
  }

  async function closeEnquiry(interestId: string) {
    setError(null);
    setNotice(null);
    setPending(interestId);
    try {
      await postJson(`/roommate/interests/${interestId}/close`);
      setNotice('The enquiry was closed.');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError
          ? { message: err.message, code: err.code }
          : { message: 'Could not reach House For Rent. Nothing changed.' },
      );
    } finally {
      setPending(null);
    }
  }

  if (interests.length === 0) {
    return (
      <section className="card stack">
        <h2 className="h3">Enquiries</h2>
        <p className="muted" style={{ margin: 0 }}>
          When someone expresses interest in this post, their message appears
          here with their display name - no phone numbers are exchanged by the
          platform.
        </p>
      </section>
    );
  }

  return (
    <section className="card stack">
      <h2 className="h3">Enquiries ({interests.length})</h2>
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      {notice ? <p className="notice notice-info" role="status">{notice}</p> : null}

      <ul className="list">
        {interests.map((r) => (
          <li key={r.id} className="stack" style={{ borderBottom: '1px solid var(--line)', paddingBottom: '1rem' }}>
            <div className="row-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <strong>{r.interestedPartyName ?? 'Someone on the platform'}</strong>
              <Status tone={r.state === 'open' ? 'warn' : 'neutral'}>
                {r.state === 'open' ? 'waiting for your reply' : r.state === 'withdrawn' ? 'withdrawn by them' : 'closed'}
              </Status>
            </div>
            <p className="faint" style={{ fontSize: '0.875rem', margin: 0 }}>
              {when(r.createdAt)}
            </p>
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{r.message}</p>

            {r.ownerReply ? (
              <div>
                <p className="label" style={{ margin: 0 }}>
                  Your reply
                </p>
                <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{r.ownerReply}</p>
              </div>
            ) : null}

            {r.state === 'open' ? (
              <div className="stack" style={{ gap: '0.5rem' }}>
                {!replyOpen || replyOpen !== r.id ? (
                  <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setReplyOpen(r.id);
                        setReplyText('');
                      }}
                      disabled={pending !== null}
                    >
                      Write a reply
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => closeEnquiry(r.id)}
                      disabled={pending !== null}
                    >
                      {pending === r.id ? 'Closing…' : 'Close enquiry'}
                    </button>
                  </div>
                ) : (
                  <div className="stack" style={{ gap: '0.5rem' }}>
                    <textarea
                      className="textarea"
                      rows={3}
                      maxLength={1000}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Answer their question, suggest a time to talk, or explain the arrangement."
                      aria-label={`Reply to ${r.interestedPartyName ?? 'this enquiry'}`}
                    />
                    <div className="row" style={{ gap: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => sendReply(r.id)}
                        disabled={pending !== null || replyText.trim().length < 10}
                      >
                        {pending === r.id ? 'Sending…' : 'Send reply'}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReplyOpen(null)}>
                        Cancel
                      </button>
                    </div>
                    <p className="hint" style={{ margin: 0 }}>
                      One reply per enquiry. Your display name is shown; your
                      phone number is not.
                    </p>
                  </div>
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
