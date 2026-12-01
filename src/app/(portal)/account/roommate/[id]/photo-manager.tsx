'use client';

/**
 * The poster's photo manager: upload and remove photographs on their own
 * post, with the honest counter for the offering post's five-photo
 * minimum - submission is refused below it, and the counter says so BEFORE
 * the refusal happens, not after.
 *
 * Uploads go over real HTTP (multipart) through the same pipeline as every
 * other image on the platform; the client renders results, never fakes them.
 */
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { postFile, postJson, ClientApiError } from '@/lib/client';
import { ApiAlert, Icon } from '@/app/ui';
import { MediaImage } from '@/app/media-image';

export interface PhotoManagerProps {
  postId: string;
  postType: string;
  photos: Array<{ id: string; mediaAssetId: string; thumbUrl: string; url: string }>;
  state: string;
}

const MAX_PHOTOS = 12;
const MIN_OFFERING = 5;

export function PhotoManager({ postId, postType, photos, state }: PhotoManagerProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const frozen = state === 'closed' || state === 'removed';
  const count = photos.length;
  const belowMinimum = postType === 'offering_room' && count < MIN_OFFERING;

  async function onUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const input = fileRef.current;
    const file = input?.files?.[0];
    if (!file) {
      setError({ message: 'Choose a photograph first.' });
      return;
    }
    setPending('upload');
    try {
      await postFile(`/roommate/posts/${postId}/photos`, file);
      if (input) input.value = '';
      setNotice('Photograph added.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(null);
    }
  }

  async function onDelete(mediaAssetId: string) {
    setError(null);
    setNotice(null);
    setPending(mediaAssetId);
    try {
      await postJson(`/roommate/posts/${postId}/photos`, { mediaAssetId }, 'DELETE');
      setNotice('Photograph removed.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="card stack">
      <div className="row-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
        <h2 className="h3">Photographs</h2>
        <span className={belowMinimum ? 'badge badge-warn' : 'badge badge-ok'}>
          {count} of {postType === 'offering_room' ? `${MIN_OFFERING} minimum` : MAX_PHOTOS}
        </span>
      </div>

      {postType === 'offering_room' ? (
        <p className={belowMinimum ? 'hint' : 'muted'} style={{ margin: 0 }}>
          {belowMinimum
            ? `An offering post needs at least ${MIN_OFFERING} photographs of the accommodation - interior and exterior - before it can go for review.`
            : 'The set meets the minimum. Up to 12 photographs are carried.'}
        </p>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          Photographs are optional on a seeking post, but a real photo of you or the kind of place you want helps people respond.
        </p>
      )}

      {error ? <ApiAlert message={error.message} code={error.code} /> : null}
      {notice ? <p className="notice notice-info" role="status">{notice}</p> : null}

      {photos.length > 0 ? (
        <div className="photo-strip">
          {photos.map((p) => (
            <figure key={p.id} className="photo-strip-item">
              <MediaImage src={p.thumbUrl} alt="Photograph on your post" />
              <figcaption>
                {!frozen ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="Remove this photograph"
                    onClick={() => onDelete(p.mediaAssetId)}
                    disabled={pending === p.mediaAssetId}
                  >
                    {pending === p.mediaAssetId ? 'Removing…' : 'Remove'}
                  </button>
                ) : (
                  <span>On your post</span>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="media">
          <div className="media-empty">
            <Icon.camera size={20} />
            <span>No photographs yet</span>
          </div>
        </div>
      )}

      {!frozen && count < MAX_PHOTOS ? (
        <form onSubmit={onUpload} className="stack">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="input"
            aria-label="Choose a photograph"
          />
          <p className="hint">JPEG, PNG or WebP, up to 4 MB each. Show the house inside AND outside - the minimum five photographs should cover both. Location metadata is stripped automatically.</p>
          <button type="submit" className="btn btn-secondary" disabled={pending === 'upload'}>
            {pending === 'upload' ? 'Uploading…' : 'Add photograph'}
          </button>
        </form>
      ) : null}

      {!frozen && count >= MAX_PHOTOS ? (
        <p className="muted" style={{ margin: 0 }}>
          The gallery is full (12). Remove one to add another.
        </p>
      ) : null}
    </section>
  );
}

function toError(err: unknown): { message: string; code?: string | null } {
  if (err instanceof ClientApiError) return { message: err.message, code: err.code };
  return { message: 'The upload could not be completed. Nothing was changed - try again.' };
}
