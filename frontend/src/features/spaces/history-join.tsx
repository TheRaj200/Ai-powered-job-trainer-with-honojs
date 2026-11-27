import { Skeleton } from '../../components/skeleton';
import { useNavigate, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { z } from 'zod';
import { historySchema, invitePreviewSchema, entityIdSchema } from '@interview-trainer/contracts';
import { post, useResource, ActionForm, Attempts, Pages } from './spaces-ui';
export function History() {
  const [page, setPage] = useState(1);
  const { data, error } = useResource(`/spaces/history?page=${page}`, historySchema);
  return (
    <>
      <h1>Your submission history</h1>
      <p>Answers remain here after leaving a shared space.</p>
      {error && <p role="alert">{error}</p>}
      {data ? (
        <>
          <Attempts attempts={data.attempts} />
          {!data.attempts.length && <p>No submissions yet.</p>}
          <Pages page={page} hasMore={data.hasMore} setPage={setPage} />
        </>
      ) : (
        !error && <Skeleton />
      )}
    </>
  );
}
export function Join() {
  const navigate = useNavigate();
  const location = useLocation();
  const [preview, setPreview] = useState<z.infer<typeof invitePreviewSchema> | null>(null);
  const [code, setCode] = useState(new URLSearchParams(location.search).get('code') ?? '');
  return (
    <>
      <h1>Join a shared space</h1>
      <ActionForm
        label="Preview invitation"
        onSubmit={async () => {
          setPreview(null);
          setPreview(
            invitePreviewSchema.parse(await post('/spaces/invitations/preview', { code })),
          );
        }}
      >
        <label>
          Invitation code
          <input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setPreview(null);
            }}
            required
          />
        </label>
      </ActionForm>
      {preview && (
        <section className="prep-card">
          <h2>{preview.title}</h2>
          <p>{preview.goal}</p>
          <p>
            Created by {preview.creator}. The creator controls the weekly plan; your answers stay
            private from other members. Platform admins can inspect them.
          </p>
          <ActionForm
            label="Join space"
            onSubmit={async () => {
              const v = z
                .object({ spaceId: entityIdSchema })
                .parse(await post('/spaces/invitations/join', { code }));
              navigate(`/spaces/${v.spaceId}`);
            }}
          >
            {null}
          </ActionForm>
        </section>
      )}
    </>
  );
}
