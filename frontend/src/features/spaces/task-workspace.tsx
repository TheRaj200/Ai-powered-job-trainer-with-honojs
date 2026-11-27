import { useBlocker, useLocation } from 'react-router-dom';
import { Skeleton } from '../../components/skeleton';
import { Link } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  spaceDetailSchema,
  taskDetailSchema,
  draftResponseSchema,
} from '@interview-trainer/contracts';
import { useAuth } from '../auth/auth-context';
import { ExecutionPanel } from './execution-panel';
import { post, useResource, Attempts, Pages } from './spaces-ui';
const CodeEditor = lazy(() => import('./code-editor'));
export function TaskWorkspace({ id, taskId }: { id: string; taskId: string }) {
  const { session } = useAuth();
  const location = useLocation();
  const member = new URLSearchParams(location.search).get('memberId');
  const [page, setPage] = useState(1);
  const [focused, setFocused] = useState(false);
  const result = useResource(
    `/spaces/${id}/tasks/${taskId}?page=${page}${member ? `&memberId=${encodeURIComponent(member)}` : ''}`,
    taskDetailSchema,
  );
  const space = useResource(`/spaces/${id}`, spaceDetailSchema);
  const [answer, setAnswer] = useState('');
  const [revision, setRevision] = useState(0);
  const [editorVersion, setEditorVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const initialized = useRef(false);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  useEffect(() => {
    if (result.data && !initialized.current) {
      setEditorVersion(result.data.task.version);
      setAnswer(result.data.draft.answer);
      setRevision(result.data.draft.revision);
      initialized.current = true;
    }
  }, [result.data]);
  const dirty = answer !== (result.data?.draft.answer ?? '');
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (window.confirm('Leave this task? Your unsaved answer will be lost.')) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const data = result.data;
  async function save(submit: boolean) {
    if (!data || busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (submit) {
        const signature = JSON.stringify([editorVersion, answer]);
        if (pending.current?.signature !== signature)
          pending.current = { signature, key: crypto.randomUUID() };
        await post('/spaces/' + id + '/tasks/' + taskId + '/submit', {
          version: editorVersion,
          answer,
          idempotencyKey: pending.current.key,
        });
        pending.current = null;
        setAnswer('');
        setRevision(0);
        setMessage('Answer submitted.');
      } else {
        const draft = draftResponseSchema.parse(
          await post('/spaces/' + id + '/tasks/' + taskId + '/draft', {
            version: editorVersion,
            revision,
            answer,
          }),
        );
        setRevision(draft.revision);
        setMessage('Draft saved.');
      }
      result.reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Save failed. Your answer is still here.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`task-workspace ${focused ? 'is-focused' : ''}`}>
      <div className="workspace-topline">
        <Link className="breadcrumb" to={`/spaces/${id}`}>
          Back to weekly plan
        </Link>
        <button className="quiet" aria-pressed={focused} onClick={() => setFocused((v) => !v)}>
          {focused ? 'Exit focus mode' : 'Focus mode'}
        </button>
      </div>
      {result.error && <p role="alert">{result.error}</p>}
      {!data && !result.error && <Skeleton />}
      {data && (
        <>
          <header className="page-heading">
            <div>
              <span className="eyebrow">
                {data.task.coding ? 'JAVASCRIPT PRACTICE' : 'TEXT PRACTICE'}
              </span>
              <h1>{data.task.title}</h1>
            </div>
            <span className="tag">{data.task.estimatedMinutes} min</span>
          </header>
          <div className="practice-grid">
            <section className="question-panel">
              <div className="panel-caption">
                QUESTION <span>v{data.task.version}</span>
              </div>
              <p className="question-text preserve">{data.task.prompt}</p>
              {data.task.coding?.samples.map((sample, index) => (
                <section className="coding-sample" key={index}>
                  <h3>Sample {index + 1}</h3>
                  <h4>Input</h4>
                  <pre>{sample.input || '(empty)'}</pre>
                  <h4>Expected output</h4>
                  <pre>{sample.output || '(empty)'}</pre>
                </section>
              ))}
              {data.task.provenance && (
                <details>
                  <summary>
                    {data.task.provenance.origin === 'ai'
                      ? 'AI-generated practice'
                      : 'Based on your material'}
                  </summary>
                  <p>{data.task.provenance.reason}</p>
                  <ul>
                    {data.task.provenance.sources.map((source) => (
                      <li key={source.id}>
                        {source.url ? (
                          <a href={source.url} target="_blank" rel="noopener noreferrer">
                            {source.title}
                          </a>
                        ) : (
                          source.title
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="question-objective">
                <h3>Learning objective</h3>
                <p>{data.task.objective}</p>
              </div>
              <div className="answer-checklist">
                <h3>Answer checklist</h3>
                <p className="preserve">{data.task.rubric}</p>
              </div>
            </section>
            <section className="editor-panel">
              <div className="editor-heading">
                <label htmlFor={data.task.coding ? undefined : 'practice-answer'}>
                  {data.task.coding ? 'Your code' : 'Your answer'}
                </label>
                <span>
                  {busy
                    ? 'Saving…'
                    : dirty
                      ? 'Unsaved changes'
                      : revision > 0
                        ? 'Draft saved'
                        : 'Text answer'}
                </span>
              </div>
              {data.task.coding ? (
                <>
                  <Suspense fallback={<Skeleton />}>
                    <CodeEditor
                      value={answer}
                      onChange={setAnswer}
                      disabled={
                        busy ||
                        data.memberId !== session?.user.id ||
                        data.task.archived ||
                        !space.data ||
                        space.data.space.archived
                      }
                    />
                  </Suspense>
                  {data.task.coding.starterCode && (
                    <button
                      className="quiet"
                      disabled={
                        busy ||
                        data.memberId !== session?.user.id ||
                        data.task.archived ||
                        !space.data ||
                        space.data.space.archived
                      }
                      onClick={() => {
                        if (
                          !answer ||
                          window.confirm('Replace your current code with the starter code?')
                        )
                          setAnswer(data.task.coding!.starterCode);
                      }}
                    >
                      Use starter code
                    </button>
                  )}
                </>
              ) : (
                <textarea
                  id="practice-answer"
                  className="answer-editor"
                  aria-label="Your answer"
                  placeholder="Start your answer…"
                  value={answer}
                  maxLength={8000}
                  onChange={(e) => setAnswer(e.target.value)}
                  disabled={
                    busy ||
                    data.memberId !== session?.user.id ||
                    data.task.archived ||
                    !space.data ||
                    space.data.space.archived
                  }
                />
              )}
              <div className="editor-meta">
                <span>{answer.length.toLocaleString()} / 8,000</span>
                <details>
                  <summary>About AI review</summary>
                  <p>
                    Your answer and relevant study context go to the selected AI provider.{' '}
                    <Link to="/privacy">Data access</Link>
                  </p>
                </details>
              </div>
              {data.memberId !== session?.user.id ? (
                <p>Administrator view · read-only</p>
              ) : (
                <div className="editor-actions">
                  <button
                    className="secondary"
                    disabled={
                      busy || data.task.archived || !space.data || space.data.space.archived
                    }
                    onClick={() => void save(false)}
                  >
                    Save draft
                  </button>
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      !answer.trim() ||
                      data.task.archived ||
                      !space.data ||
                      space.data.space.archived
                    }
                    onClick={() => void save(true)}
                  >
                    Submit answer
                  </button>
                </div>
              )}
              {(data.task.archived || space.data?.space.archived) && (
                <p className="notice-strip">Archived · read-only</p>
              )}
              {editorVersion > 0 && editorVersion !== data.task.version && (
                <p role="alert">The question changed. Copy your answer before reloading.</p>
              )}
              {data.task.coding && (
                <ExecutionPanel
                  samples={data.task.coding.samples}
                  spaceId={id}
                  taskId={taskId}
                  memberId={data.memberId}
                  version={data.task.version}
                  code={answer}
                  disabled={
                    busy ||
                    data.memberId !== session?.user.id ||
                    data.task.archived ||
                    !space.data ||
                    space.data.space.archived ||
                    editorVersion !== data.task.version
                  }
                />
              )}
            </section>
          </div>
          {message && (
            <p className="save-message" role="status">
              {message}
            </p>
          )}
          <section className="submission-section" id="submission-history">
            <div className="section-heading">
              <h2>Submission history</h2>
              <span className="muted">
                {data.attempts.length === 0 ? 'No attempts yet' : `Page ${page}`}
              </span>
            </div>
            <Attempts attempts={data.attempts} />
            {!data.attempts.length && (
              <p className="empty-history">Your answers and feedback will appear here.</p>
            )}
            {(data.hasMore || page > 1) && (
              <Pages page={page} hasMore={data.hasMore} setPage={setPage} />
            )}
          </section>
        </>
      )}
      {space.error && <p role="alert">{space.error}</p>}
    </div>
  );
}
