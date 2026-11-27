import { PdfImport } from './pdf-import';
import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import {
  roadmapStateSchema,
  roadmapPlanSchema,
  intakeSchema,
  type RoadmapState,
  type Space,
  type RoadmapIntake,
} from '@interview-trainer/contracts';
import { useResource, post, ActionForm, Field, str } from './spaces-ui';
import { Skeleton } from '../../components/skeleton';
import { todayIn } from './design-ui';

export function RoadmapPanel({ space, onActivated }: { space: Space; onActivated: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="roadmap-section"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpen(true);
      }}
    >
      <summary className="roadmap-heading">
        <span>
          <strong>Materials & AI roadmap</strong>
          <small>Add sources, set your goal, review your plan</small>
        </span>
        <span className="roadmap-chevron" aria-hidden="true">
          ⌄
        </span>
      </summary>
      {open && <RoadmapLoader space={space} onActivated={onActivated} />}
    </details>
  );
}
function RoadmapLoader({ space, onActivated }: { space: Space; onActivated: () => void }) {
  const resource = useResource(`/roadmaps/${space.id}`, roadmapStateSchema);
  useEffect(() => {
    if (!['queued', 'processing'].includes(resource.data?.status ?? '')) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') resource.reload();
    }, 3000);
    return () => clearInterval(timer);
  }, [resource.data?.status]);
  if (!resource.data)
    return resource.error ? (
      <p role="alert">
        {resource.error} <button onClick={resource.reload}>Retry</button>
      </p>
    ) : (
      <Skeleton />
    );
  return (
    <RoadmapEditor
      key={resource.data.revision}
      state={resource.data}
      space={space}
      reload={resource.reload}
      onActivated={onActivated}
    />
  );
}
function RoadmapEditor({
  state,
  space,
  reload,
  onActivated,
}: {
  state: RoadmapState;
  space: Space;
  reload: () => void;
  onActivated: () => void;
}) {
  const startDate = todayIn(space.timezone);
  const endDate = new Date(Date.parse(startDate) + 13 * 86400000).toISOString().slice(0, 10);
  const initialIntake: RoadmapIntake = state.intake ?? {
    role: '',
    level: 'beginner',
    skills: '',
    topics: '',
    excludedTopics: '',
    language: 'English',
    startDate,
    endDate: endDate < space.targetDate ? endDate : space.targetDate,
    minutesByDay: Array(7).fill(Math.min(space.dailyMinutes, 240)),
    allowAdditions: true,
  };
  const [intake, setIntake] = useState(initialIntake);
  const [plan, setPlan] = useState(state.plan);
  const [tab, setTab] = useState<'materials' | 'goal' | 'preview'>(
    state.plan || state.status === 'queued' || state.status === 'processing'
      ? 'preview'
      : state.materials.length
        ? 'goal'
        : 'materials',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [pdfPending, setPdfPending] = useState(false);
  const editorDirty =
    !saved &&
    (JSON.stringify(intake) !== JSON.stringify(initialIntake) ||
      JSON.stringify(plan) !== JSON.stringify(state.plan));
  const dirty = editorDirty || pdfPending;
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (window.confirm('Leave without saving your roadmap changes?')) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const running = state.status === 'queued' || state.status === 'processing';
  const editable = space.canManage && !space.archived && !running && !busy;
  const base = `/roadmaps/${space.id}`;
  const action = async (path: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    setError('');
    try {
      await post(base + path, { expectedRevision: state.revision, ...body });
      setSaved(true);
      reload();
      if (path === '/activate') onActivated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Your changes are still here.');
    } finally {
      setBusy(false);
    }
  };
  const change = <K extends keyof RoadmapIntake>(key: K, value: RoadmapIntake[K]) =>
    setIntake((v) => ({ ...v, [key]: value }));
  const saveDraft = () => {
    const parsed = intakeSchema.safeParse(intake);
    const parsedPlan = plan ? roadmapPlanSchema.safeParse(plan) : null;
    if (!parsed.success || (parsedPlan && !parsedPlan.success)) {
      const labels: Record<string, string> = {
        role: 'Target role',
        currentSkills: 'Current skills',
        skills: 'Current skills',
        topics: 'Topics',
        language: 'Language',
        startDate: 'Start date',
        endDate: 'End date',
        minutesByDay: 'Daily availability',
      };
      const issues = !parsed.success
        ? parsed.error.issues
        : parsedPlan && !parsedPlan.success
          ? parsedPlan.error.issues
          : [];
      setError(
        issues
          .slice(0, 4)
          .map(
            (issue) =>
              `${labels[String(issue.path[0])] ?? (issue.path.join(' → ') || 'Planning window')}: ${issue.message}`,
          )
          .join(' '),
      );
      return;
    }
    void action('/draft', {
      intake: parsed.data,
      plan: parsedPlan?.success ? parsedPlan.data : null,
    });
  };
  return (
    <div className="roadmap-editor">
      <div className="roadmap-tabs" aria-label="Roadmap sections">
        {(['materials', 'goal', 'preview'] as const).map((t) => (
          <button
            key={t}
            disabled={busy}
            aria-pressed={tab === t}
            onClick={() => {
              if (pdfPending && t !== tab && !window.confirm('Discard the unsaved PDF text?'))
                return;
              if (t !== tab) setPdfPending(false);
              setTab(t);
            }}
          >
            {t === 'materials'
              ? '1. Materials'
              : t === 'goal'
                ? '2. Goal & time'
                : '3. Review plan'}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            onClick={() => {
              if (!dirty || window.confirm('Reload and discard unsaved changes?')) {
                setIntake(initialIntake);
                setPlan(state.plan);
                setSaved(false);
                reload();
              }
            }}
          >
            Reload saved version
          </button>
        </p>
      )}
      {state.error && <p role="alert">{state.error}</p>}
      {tab === 'materials' && (
        <>
          {editorDirty && <p role="status">Save goal or plan edits before changing materials.</p>}
          <p>
            Shared-space members can read these sources. Links are saved as references; paste their
            content to use it in a plan.
          </p>
          <p className="muted">Up to 20 sources · 24,000 text characters total.</p>
          {space.canManage && (
            <PdfImport
              spaceId={space.id}
              revision={state.revision}
              disabled={!editable || editorDirty || state.materials.length >= 20}
              remaining={Math.max(
                0,
                24000 - state.materials.reduce((n, m) => n + m.text.length, 0),
              )}
              onSaved={reload}
              onPending={setPdfPending}
            />
          )}
          {state.materials.map((m) => (
            <article className="prep-card" key={m.id}>
              <h3>{m.title}</h3>
              <p>
                {m.kind === 'pdf' ? `PDF · ${m.pdf?.pages} pages` : m.kind} ·{' '}
                {m.text ? `${m.text.length} characters` : 'Reference only'}
              </p>
              {m.url && (
                <a href={m.url} target="_blank" rel="noopener noreferrer">
                  Open source
                </a>
              )}
              {m.text && (
                <details>
                  <summary>View original text</summary>
                  <p className="preserve">{m.text}</p>
                </details>
              )}
              {space.canManage && (
                <button
                  disabled={!editable || dirty}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Remove this source? The current draft will be cleared; activated tasks stay saved.',
                      )
                    )
                      void action(`/materials/${m.id}/remove`);
                  }}
                >
                  Remove source
                </button>
              )}
            </article>
          ))}
          {space.canManage && (
            <details className="material-paste">
              <summary>Paste text or add a link</summary>
              <fieldset disabled={!editable || dirty}>
                <ActionForm
                  label="Add material"
                  onSubmit={async (f) => {
                    await post(base + '/materials', {
                      expectedRevision: state.revision,
                      material: {
                        title: str(f, 'title'),
                        kind: str(f, 'kind'),
                        text: str(f, 'text'),
                        url: str(f, 'url'),
                      },
                    });
                    reload();
                  }}
                >
                  <Field name="title" label="Source title" maxLength={120} />
                  <label>
                    Material type
                    <select name="kind">
                      <option value="questions">Questions</option>
                      <option value="topics">Topics</option>
                      <option value="notes">Notes</option>
                      <option value="link">Reference link</option>
                    </select>
                  </label>
                  <Field
                    name="text"
                    label="Original text"
                    type="textarea"
                    required={false}
                    maxLength={12000}
                  />
                  <Field
                    name="url"
                    label="Source URL (optional for pasted text)"
                    type="url"
                    required={false}
                    maxLength={2000}
                  />
                </ActionForm>
              </fieldset>
            </details>
          )}
        </>
      )}
      {tab === 'goal' && (
        <div className="prep-form">
          <p>
            {space.goal} · Creator timezone: {space.timezone}
          </p>
          <p className="muted">
            This window supports up to four weeks and 20 text-answer tasks. Level and skills are
            self-reported.
          </p>
          <fieldset disabled={!editable}>
            <label>
              Target role
              <input
                value={intake.role}
                maxLength={120}
                onChange={(e) => change('role', e.target.value)}
              />
            </label>
            <label>
              Current level
              <select
                value={intake.level}
                onChange={(e) => change('level', e.target.value as RoadmapIntake['level'])}
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="experienced">Experienced</option>
              </select>
            </label>
            <label>
              Current skills and weak areas
              <textarea
                value={intake.skills}
                maxLength={1500}
                onChange={(e) => change('skills', e.target.value)}
              />
            </label>
            <label>
              Topics to cover
              <textarea
                value={intake.topics}
                maxLength={1500}
                onChange={(e) => change('topics', e.target.value)}
              />
            </label>
            <label>
              Topics to exclude
              <input
                value={intake.excludedTopics}
                maxLength={1000}
                onChange={(e) => change('excludedTopics', e.target.value)}
              />
            </label>
            <label>
              Response language
              <input
                value={intake.language}
                maxLength={60}
                onChange={(e) => change('language', e.target.value)}
              />
            </label>
            <div className="roadmap-dates">
              <label>
                Start date
                <input
                  type="date"
                  min={startDate}
                  max={space.targetDate}
                  value={intake.startDate}
                  onChange={(e) => change('startDate', e.target.value)}
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  min={intake.startDate}
                  max={space.targetDate}
                  value={intake.endDate}
                  onChange={(e) => change('endDate', e.target.value)}
                />
              </label>
            </div>
            <p>Available minutes each day (0 = rest day)</p>
            <div className="roadmap-days">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => (
                <label key={day}>
                  {day}
                  <input
                    aria-label={`${day} minutes`}
                    type="number"
                    min={0}
                    max={240}
                    value={intake.minutesByDay[i]}
                    onChange={(e) =>
                      change(
                        'minutesByDay',
                        intake.minutesByDay.map((n, j) => (j === i ? Number(e.target.value) : n)),
                      )
                    }
                  />
                </label>
              ))}
            </div>
            <label className="roadmap-check">
              <input
                type="checkbox"
                checked={intake.allowAdditions}
                onChange={(e) => change('allowAdditions', e.target.checked)}
              />
              Allow relevant AI practice additions, clearly labelled
            </label>
            <button onClick={saveDraft}>Save goal & draft</button>
          </fieldset>
        </div>
      )}
      {tab === 'preview' && (
        <>
          {running && (
            <p role="status">
              {state.status === 'queued' ? 'Your plan is queued.' : 'Building your roadmap…'} You
              can leave and return; inputs are saved.
            </p>
          )}
          {!plan && !running && (
            <p>Save your goal and source material, then generate a draft to review.</p>
          )}
          {plan && (
            <>
              <p>{plan.summary}</p>
              {!!plan.gaps.length && (
                <details open>
                  <summary>Coverage & gaps</summary>
                  <ul>
                    {plan.gaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </details>
              )}
              {plan.weeks.map((week, wi) => (
                <section className="prep-card" key={wi}>
                  <div className="prep-form">
                    <label>
                      Milestone title
                      <input
                        disabled={!editable}
                        value={week.title}
                        onChange={(e) =>
                          setPlan(
                            (p) =>
                              p && {
                                ...p,
                                weeks: p.weeks.map((w, i) =>
                                  i === wi ? { ...w, title: e.target.value } : w,
                                ),
                              },
                          )
                        }
                      />
                    </label>
                  </div>
                  <p>
                    {week.startDate} – {week.endDate} ·{' '}
                    {week.tasks.reduce((n, t) => n + t.estimatedMinutes, 0)} min
                  </p>
                  {week.tasks.map((task, ti) => (
                    <details key={ti} className="roadmap-task">
                      <summary>
                        {task.title} · {task.estimatedMinutes} min ·{' '}
                        {task.origin === 'ai' ? 'AI practice' : 'From your material'}
                      </summary>
                      <p>{task.reason}</p>
                      <p>
                        Sources:{' '}
                        {task.sourceIds
                          .map(
                            (id) =>
                              state.materials.find((m) => m.id === id)?.title ??
                              'Unavailable source',
                          )
                          .join(', ') || 'AI-generated practice'}
                      </p>
                      <div className="prep-form">
                        <fieldset disabled={!editable}>
                          {(
                            [
                              'title',
                              'prompt',
                              'objective',
                              'rubric',
                              'scheduledDate',
                              'estimatedMinutes',
                            ] as const
                          ).map((field) => (
                            <label key={field}>
                              {
                                {
                                  title: 'Task title',
                                  prompt: 'Question',
                                  objective: 'Objective',
                                  rubric: 'Review criteria',
                                  scheduledDate: 'Practice date',
                                  estimatedMinutes: 'Minutes',
                                }[field]
                              }
                              <input
                                type={
                                  field === 'estimatedMinutes'
                                    ? 'number'
                                    : field === 'scheduledDate'
                                      ? 'date'
                                      : 'text'
                                }
                                value={task[field]}
                                onChange={(e) =>
                                  setPlan(
                                    (p) =>
                                      p && {
                                        ...p,
                                        weeks: p.weeks.map((w, i) =>
                                          i !== wi
                                            ? w
                                            : {
                                                ...w,
                                                tasks: w.tasks.map((t, j) =>
                                                  j !== ti
                                                    ? t
                                                    : {
                                                        ...t,
                                                        [field]:
                                                          field === 'estimatedMinutes'
                                                            ? Number(e.target.value)
                                                            : e.target.value,
                                                      },
                                                ),
                                              },
                                        ),
                                      },
                                  )
                                }
                              />
                            </label>
                          ))}
                          <button
                            onClick={() =>
                              setPlan(
                                (p) =>
                                  p && {
                                    ...p,
                                    weeks: p.weeks
                                      .map((w, i) =>
                                        i === wi
                                          ? { ...w, tasks: w.tasks.filter((_, j) => j !== ti) }
                                          : w,
                                      )
                                      .filter((w) => w.tasks.length),
                                  },
                              )
                            }
                          >
                            Remove task from draft
                          </button>
                        </fieldset>
                      </div>
                    </details>
                  ))}
                </section>
              ))}
              <p className="muted">
                {state.provider} / {state.model} · Generated practice is not verified recent
                interview content.
              </p>
            </>
          )}
          {space.canManage && (
            <div className="prep-actions">
              <button
                disabled={!editable || !state.intake || dirty}
                onClick={() => {
                  if (
                    !plan ||
                    window.confirm(
                      'Generate a new draft? The current active tasks stay unchanged until activation.',
                    )
                  )
                    void action('/generate');
                }}
              >
                {plan ? 'Generate another draft' : 'Generate roadmap'}
              </button>
              {plan && (
                <button disabled={!editable || !dirty} onClick={saveDraft}>
                  Save plan changes
                </button>
              )}
              {state.status === 'ready' && (
                <button
                  disabled={!editable || dirty}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Activate this plan? Previous AI-plan tasks will be archived; attempts and manual tasks stay saved.',
                      )
                    )
                      void action('/activate');
                  }}
                >
                  Activate plan
                </button>
              )}
            </div>
          )}
          {dirty && <p role="status">Save your changes before generating or activating.</p>}
          {state.status === 'active' && (
            <p role="status">Plan activated. Your tasks are in the weekly plan below.</p>
          )}
        </>
      )}
    </div>
  );
}
