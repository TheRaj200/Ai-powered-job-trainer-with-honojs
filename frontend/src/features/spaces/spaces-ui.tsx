import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { queryClient } from '../../lib/query-client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { z } from 'zod';
import type { Attempt } from '@interview-trainer/contracts';
import { api } from '../../lib/api';
import { ReviewPanel } from './review-panel';
export const post = async (path: string, body: unknown = {}) => {
  const result = await api(path, { method: 'POST', body: JSON.stringify(body) });
  await queryClient.invalidateQueries({ queryKey: ['resource'] });
  return result;
};
export function useResource<T>(path: string, schema: z.ZodType<T>) {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ['resource', session?.user.id, path],
    queryFn: async ({ signal }) => schema.parse(await api(path, { signal })),
    enabled: !!session,
  });
  const denied =
    query.error && 'status' in query.error && [401, 403, 404].includes(Number(query.error.status));
  return {
    data: denied ? null : (query.data ?? null),
    error: query.error?.message ?? '',
    reload: () => {
      void query.refetch();
    },
  };
}
export function ActionForm({
  children,
  onSubmit,
  label = 'Save',
}: {
  children: ReactNode;
  onSubmit: (data: FormData) => Promise<void>;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    try {
      await onSubmit(new FormData(form));
      form.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="prep-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        {children}
        <button type="submit">{busy ? 'Saving…' : label}</button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export function Field({
  name,
  label,
  type = 'text',
  value,
  required = true,
  maxLength,
  max,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string | number;
  required?: boolean;
  maxLength?: number;
  max?: string | number;
}) {
  return (
    <label>
      {label}
      {type === 'textarea' ? (
        <textarea
          aria-label={label}
          name={name}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
        />
      ) : (
        <input
          name={name}
          type={type}
          max={max}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
        />
      )}
    </label>
  );
}
export const str = (f: FormData, k: string) => String(f.get(k) ?? '');
function AttemptCard({ attempt: a }: { attempt: Attempt }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="prep-card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {a.snapshot.title} · version {a.version} · {new Date(a.createdAt).toLocaleString()}
      </summary>
      <p>{a.spaceTitle}</p>
      <h4>Question at submission</h4>
      <p className="preserve">{a.snapshot.prompt}</p>
      <h4>Your answer</h4>
      <p className="preserve">{a.answer}</p>
      {open && <ReviewPanel id={a.id} />}
    </details>
  );
}
export function Attempts({ attempts }: { attempts: Attempt[] }) {
  return (
    <>
      {attempts.map((a) => (
        <AttemptCard key={a.id} attempt={a} />
      ))}
    </>
  );
}
export function Pages({
  page,
  hasMore,
  setPage,
}: {
  page: number;
  hasMore: boolean;
  setPage: (p: number) => void;
}) {
  return (
    <div className="prep-actions">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      <button disabled={!hasMore} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
