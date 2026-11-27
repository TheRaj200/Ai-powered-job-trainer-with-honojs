import { Skeleton } from '../../components/skeleton';
import { useEffect, useState } from 'react';
import { reviewResponseSchema, referenceListSchema } from '@interview-trainer/contracts';
import { api } from '../../lib/api';
// Keep this module independent of spaces-ui to avoid circular component imports.
export function ReviewPanel({ id }: { id: string }) {
  const [review, setReview] = useState<ReturnType<typeof reviewResponseSchema.parse> | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (!active) return;
      if (document.visibilityState !== 'visible') {
        timer = setTimeout(() => void load(), 5000);
        return;
      }
      try {
        const value = reviewResponseSchema.parse(await api(`/reviews/attempts/${id}`));
        if (!active) return;
        setReview(value);
        setError('');
        if (value.status === 'queued' || value.status === 'processing')
          timer = setTimeout(() => void load(), 5000);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Could not load review.');
      }
    };
    void load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, tick]);
  const reasons: Record<string, string> = {
    provider_not_configured: 'AI reviews are not configured yet.',
    DAILY_LIMIT: 'Daily review limit reached. Try again tomorrow (UTC).',
    PROVIDER_AUTH: 'The selected provider credentials need attention.',
    INVALID_OUTPUT: 'The provider returned an invalid review.',
    UNGROUNDED_OUTPUT: 'The review contained evidence or citations we could not verify.',
    INCOMPLETE_OR_REFUSED: 'The provider did not return a complete review.',
    ACCESS_REVOKED: 'Review processing stopped because access changed.',
    REVIEW_LIMIT: 'This submission reached its review attempt limit.',
  };
  return (
    <section aria-label="AI feedback">
      <h4>AI feedback</h4>
      {error && (
        <p role="alert">
          {error} <button onClick={() => setTick((t) => t + 1)}>Reload feedback</button>
        </p>
      )}
      {!review && !error && <Skeleton />}
      {review && (
        <>
          <p>
            {review.status === 'unavailable'
              ? 'AI review unavailable.'
              : review.status === 'queued'
                ? 'Review queued.'
                : review.status === 'processing'
                  ? 'Review in progress…'
                  : review.status === 'failed'
                    ? 'Review could not be completed.'
                    : 'Review completed.'}{' '}
            {review.reason &&
              (reasons[review.reason] ?? 'The provider is temporarily unavailable. Retry later.')}
          </p>
          {review.provider && (
            <small>
              {review.provider} · {review.model}
            </small>
          )}
          {review.canRetry && (
            <button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void api(`/reviews/attempts/${id}/retry`, { method: 'POST', body: '{}' })
                  .then(() => setTick((t) => t + 1))
                  .catch((e) => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? 'Queuing…' : 'Request AI review'}
            </button>
          )}
          {review.feedback && (
            <>
              <p>{review.feedback.summary}</p>
              <h4>Strengths</h4>
              {review.feedback.strengths.map((s, i) => (
                <div key={i}>
                  <p>{s.point}</p>
                  <blockquote>{s.evidence}</blockquote>
                </div>
              ))}
              <h4>Improve next</h4>
              {review.feedback.issues.map((s, i) => (
                <div key={i}>
                  <p>
                    <strong>{s.issue}</strong>
                  </p>
                  {s.evidence && <blockquote>{s.evidence}</blockquote>}
                  <p>{s.suggestion}</p>
                  {s.sourceIds.length > 0 && (
                    <small>
                      Sources:{' '}
                      {s.sourceIds
                        .map((id) => review.sources.find((source) => source.id === id)?.title ?? id)
                        .join(', ')}
                    </small>
                  )}
                </div>
              ))}
              <ol>
                {review.feedback.nextSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              {review.feedback.uncertainty && <p>Limitations: {review.feedback.uncertainty}</p>}
              <details>
                <summary>Retrieved context ({review.sources.length})</summary>
                {review.sources.map((s) => (
                  <div key={s.id}>
                    <h4>
                      {s.title} ·{' '}
                      {s.kind === 'reference' ? 'Reference note' : 'Your previous attempt'}
                    </h4>
                    <p className="preserve">{s.text}</p>
                  </div>
                ))}
              </details>
            </>
          )}
          <p>
            AI feedback can be mistaken. Submission activity is not an interview-readiness score.
          </p>
        </>
      )}
    </section>
  );
}
export function ReferenceNotes({ spaceId }: { spaceId: string }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<ReturnType<typeof referenceListSchema.parse> | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void api(`/reviews/spaces/${spaceId}/references`)
      .then((v) => {
        if (active) setNotes(referenceListSchema.parse(v));
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [spaceId, tick, open]);
  async function write(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) });
      setTick((t) => t + 1);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save references.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="prep-card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Reference notes for AI reviews</summary>
      <p>
        Paste trusted study notes here. Members can read these shared references. Reviews retrieve
        relevant excerpts alongside the learner’s own earlier attempts.
      </p>
      {error && <p role="alert">{error}</p>}
      {notes?.canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            void write(`/reviews/spaces/${spaceId}/references`, { title, text }).then((ok) => {
              if (ok) {
                setTitle('');
                setText('');
              }
            });
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Reference title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={150}
                required
              />
            </label>
            <label>
              Reference text
              <textarea
                aria-label="Reference text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={12000}
                required
              />
            </label>
            <button>Add reference</button>
          </fieldset>
        </form>
      )}
      {notes?.references.map((n) => (
        <details key={n.id}>
          <summary>{n.title}</summary>
          <p className="preserve">{n.text}</p>
          {notes.canManage && (
            <button
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    'Remove this reference from future reviews? Existing reviews keep their source snapshots.',
                  )
                )
                  void write(`/reviews/spaces/${spaceId}/references/${n.id}/remove`, {});
              }}
            >
              Remove reference
            </button>
          )}
        </details>
      ))}
    </details>
  );
}
