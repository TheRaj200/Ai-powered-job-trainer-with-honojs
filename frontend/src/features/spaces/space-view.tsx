import { RoadmapPanel } from './roadmap-panel';
import { Skeleton } from '../../components/skeleton';
import { useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { Icon, shortDate, todayIn } from './design-ui';
import { useState } from 'react';
import { ReferenceNotes } from './review-panel';
import { z } from 'zod';
import {
  spaceDetailSchema,
  createMilestoneSchema,
  codingSchema,
  progressSchema,
  invitationSchema,
  invitationCreatedSchema,
  type Task,
} from '@interview-trainer/contracts';
import { useAuth } from '../auth/auth-context';
import { post, useResource, ActionForm, Field, str } from './spaces-ui';
function TaskForm({
  spaceId,
  milestones,
  task,
  onDone,
}: {
  spaceId: string;
  milestones: { id: string; title: string }[];
  task?: Task;
  onDone: () => void;
}) {
  const [coding, setCoding] = useState(!!task?.coding);
  const [samples, setSamples] = useState(task?.coding?.samples ?? [{ input: '', output: '' }]);
  return (
    <ActionForm
      label={task ? 'Save new version' : 'Create task'}
      onSubmit={async (f) => {
        await post(`/spaces/${spaceId}/tasks${task ? `/${task.id}/edit` : ''}`, {
          milestoneId: str(f, 'milestoneId'),
          title: str(f, 'title'),
          prompt: str(f, 'prompt'),
          objective: str(f, 'objective'),
          rubric: str(f, 'rubric'),
          scheduledDate: str(f, 'scheduledDate'),
          estimatedMinutes: Number(f.get('estimatedMinutes')),
          ...(coding
            ? {
                coding: codingSchema.parse({
                  language: 'javascript',
                  starterCode: str(f, 'starterCode'),
                  samples,
                }),
              }
            : {}),
          ...(task ? { expectedVersion: task.version } : {}),
        });
        onDone();
      }}
    >
      <label>
        Weekly milestone
        <select
          aria-label="Weekly milestone"
          name="milestoneId"
          defaultValue={task?.milestoneId}
          required
        >
          {milestones.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <Field name="title" label="Task title" value={task?.title} maxLength={150} />
      <label>
        Practice type
        <select
          aria-label="Practice type"
          value={coding ? 'coding' : 'text'}
          onChange={(e) => setCoding(e.target.value === 'coding')}
        >
          <option value="text">Text answer</option>
          <option value="coding">JavaScript coding</option>
        </select>
      </label>
      {coding && (
        <>
          <Field
            name="starterCode"
            label="Starter code"
            type="textarea"
            required={false}
            value={task?.coding?.starterCode}
            maxLength={8000}
          />
          <p className="muted">
            For browser practice, read the sample from <code>input</code> or <code>readline()</code>
            and print with <code>console.log()</code>. Node.js imports and npm packages require a
            separate server runtime. Samples are public examples, not hidden tests.
          </p>
          {samples.map((sample, index) => (
            <fieldset key={index} className="coding-sample">
              <legend>Sample {index + 1}</legend>
              <label>
                Input
                <textarea
                  aria-label={`Sample ${index + 1} input`}
                  value={sample.input}
                  maxLength={2000}
                  onChange={(e) =>
                    setSamples(
                      samples.map((s, i) => (i === index ? { ...s, input: e.target.value } : s)),
                    )
                  }
                />
              </label>
              <label>
                Expected output
                <textarea
                  aria-label={`Sample ${index + 1} output`}
                  value={sample.output}
                  maxLength={2000}
                  onChange={(e) =>
                    setSamples(
                      samples.map((s, i) => (i === index ? { ...s, output: e.target.value } : s)),
                    )
                  }
                />
              </label>
              {samples.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSamples(samples.filter((_, i) => i !== index))}
                >
                  Remove sample {index + 1}
                </button>
              )}
            </fieldset>
          ))}
          {samples.length < 5 && (
            <button
              type="button"
              onClick={() => setSamples([...samples, { input: '', output: '' }])}
            >
              Add sample
            </button>
          )}
        </>
      )}
      <Field
        name="prompt"
        label="Question / instructions"
        type="textarea"
        value={task?.prompt}
        maxLength={6000}
      />
      <Field name="objective" label="Learning objective" value={task?.objective} maxLength={1000} />
      <Field
        name="rubric"
        label="What should a good answer cover?"
        type="textarea"
        value={task?.rubric}
        maxLength={2000}
      />
      <Field
        name="scheduledDate"
        label="Suggested practice date"
        type="date"
        value={task?.scheduledDate}
      />
      <Field
        name="estimatedMinutes"
        label="Estimated minutes"
        type="number"
        value={task?.estimatedMinutes ?? 30}
      />
    </ActionForm>
  );
}
const invitesSchema = z.object({ invitations: z.array(invitationSchema) });
function Invitations({ id }: { id: string }) {
  const { data, error, reload } = useResource(`/spaces/${id}/invitations`, invitesSchema);
  const [link, setLink] = useState('');
  return (
    <details className="prep-card">
      <summary>Invite friends</summary>
      <ActionForm
        label="Create 7-day invitation"
        onSubmit={async () => {
          const v = invitationCreatedSchema.parse(await post(`/spaces/${id}/invitations`));
          setLink(`${window.location.origin}/join?code=${v.code}`);
          reload();
        }}
      >
        <p>Anyone with this link can join. Share only with your group.</p>
      </ActionForm>
      {link && (
        <label>
          Copy this link (shown once)
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {data?.invitations.map((i) => (
        <div key={i.id}>
          <span>
            Expires {new Date(i.expiresAt).toLocaleString()} {i.revoked ? '— Revoked' : ''}
          </span>
          {!i.revoked && (
            <ActionForm
              label="Revoke invitation"
              onSubmit={async () => {
                await post(`/spaces/${id}/invitations/${i.id}/revoke`);
                reload();
              }}
            >
              {null}
            </ActionForm>
          )}
        </div>
      ))}
    </details>
  );
}
export function SpaceView({ id }: { id: string }) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const { data, error, reload } = useResource(`/spaces/${id}`, spaceDetailSchema);
  const progress = useResource(`/spaces/${id}/progress`, progressSchema);
  const [filter, setFilter] = useState('all');
  if (error)
    return (
      <p role="alert">
        {error} <button onClick={reload}>Retry</button>
      </p>
    );
  if (!data) return <Skeleton />;
  const { space, milestones, tasks, members } = data;
  const mine = progress.data?.members.find((m) => m.id === session?.user.id);
  const today = todayIn(space.timezone);
  const statusOf = (id: string) => mine?.statuses.find((s) => s.taskId === id)?.status;
  const filtered = tasks.filter(
    (t) =>
      filter === 'all' ||
      (!t.archived &&
        (filter === 'today'
          ? t.scheduledDate === today
          : filter === 'submitted'
            ? statusOf(t.id) === 'submitted'
            : statusOf(t.id) !== 'submitted')),
  );
  const refresh = () => {
    reload();
    progress.reload();
  };
  return (
    <>
      <Link className="breadcrumb" to="/dashboard">
        My spaces / {space.mode === 'shared' ? 'Shared space' : 'Personal space'}
      </Link>
      <header className="page-heading">
        <div>
          <h1>{space.title}</h1>
          <p className="page-description">{space.goal}</p>
        </div>
        <span className="tag">
          {space.archived ? 'Archived' : `${space.dailyMinutes} min / day`}
        </span>
      </header>
      <div className="plan-facts">
        <span>
          Target <strong>{shortDate(space.targetDate)}</strong>
        </span>
        <span>
          {members.length} {members.length === 1 ? 'member' : 'members'}
        </span>
        <span>{space.timezone}</span>
      </div>
      {space.archived && (
        <p role="status" className="notice-strip">
          Archived. Restore this space to continue.
        </p>
      )}
      <RoadmapPanel space={space} onActivated={refresh} />
      <div className="plan-layout">
        <div className="plan-main">
          <div className="section-heading">
            <h2>Weekly plan</h2>
            {mine && (
              <span className="muted">
                {mine.submitted} / {progress.data?.totalTasks} submitted
              </span>
            )}
          </div>
          {mine && (
            <progress
              className="plan-progress"
              aria-label="Your submitted tasks"
              max={Math.max(1, progress.data?.totalTasks ?? 1)}
              value={mine.submitted}
            />
          )}
          {space.canManage && !space.archived && (
            <div className="plan-tools">
              <details className="prep-card">
                <summary>Add weekly milestone</summary>
                <ActionForm
                  label="Add milestone"
                  onSubmit={async (f) => {
                    const parsed = createMilestoneSchema.safeParse({
                      title: str(f, 'title'),
                      startDate: str(f, 'startDate'),
                      endDate: str(f, 'endDate'),
                    });
                    if (!parsed.success)
                      throw new Error(parsed.error.issues.map((i) => i.message).join(' '));
                    if (parsed.data.endDate > space.targetDate)
                      throw new Error(
                        'Milestone must finish on or before the space target date: ' +
                          space.targetDate +
                          '.',
                      );
                    await post('/spaces/' + id + '/milestones', parsed.data);
                    refresh();
                  }}
                >
                  <p className="muted">
                    Choose 1–7 days, ending by {shortDate(space.targetDate)}. Start and end dates
                    both count.
                  </p>
                  <Field name="title" label="Milestone title" maxLength={100} />
                  <div className="form-columns">
                    <Field
                      name="startDate"
                      label="Week starts"
                      type="date"
                      max={space.targetDate}
                    />
                    <Field
                      name="endDate"
                      label="Week ends (within 7 days)"
                      type="date"
                      max={space.targetDate}
                    />
                  </div>
                </ActionForm>
              </details>
              {milestones.length > 0 && (
                <details className="prep-card">
                  <summary>Add a task</summary>
                  <TaskForm spaceId={id} milestones={milestones} onDone={refresh} />
                </details>
              )}
            </div>
          )}
          <div className="filter-bar" aria-label="Task filters">
            {[
              ['all', 'All tasks'],
              ['today', 'Today'],
              ['pending', 'To do'],
              ['submitted', 'Submitted'],
            ].map(([key, label]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key!)}>
                {label}
              </button>
            ))}
          </div>
          {!milestones.length && (
            <div className="empty-state">
              <Icon name="spaces" />
              <h3>Your plan starts here.</h3>
              <p>
                {space.canManage
                  ? 'Add a milestone, then your first question.'
                  : 'Your creator hasn’t added a plan yet.'}
              </p>
            </div>
          )}
          {milestones.map((m) => {
            const weekTasks = filtered
              .filter((t) => t.milestoneId === m.id)
              .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
            if (filter !== 'all' && !weekTasks.length) return null;
            return (
              <section className="milestone" key={m.id}>
                <header>
                  <h3>{m.title}</h3>
                  <small>
                    {shortDate(m.startDate)} – {shortDate(m.endDate)}
                  </small>
                </header>
                {!weekTasks.length && <p className="milestone-empty">No tasks in this week yet.</p>}
                {weekTasks.map((t) => {
                  const status = statusOf(t.id);
                  return (
                    <div
                      className={`task-row ${status === 'submitted' ? 'task-submitted' : ''}`}
                      key={t.id}
                    >
                      <span className="task-state" aria-hidden="true">
                        {status === 'submitted' ? <Icon name="check" /> : <Icon name="clock" />}
                      </span>
                      <div className="task-row-title">
                        <Link to={`/spaces/${id}/tasks/${t.id}`}>{t.title}</Link>
                        <small>
                          {shortDate(t.scheduledDate)} · {t.estimatedMinutes} min
                        </small>
                      </div>
                      <span className={`tag ${status === 'submitted' ? 'tag-done' : ''}`}>
                        {t.archived
                          ? 'Archived'
                          : status === 'submitted'
                            ? 'Submitted'
                            : status === 'draft'
                              ? 'Draft'
                              : mine
                                ? 'To do'
                                : '—'}
                      </span>
                      {space.canManage && !space.archived && (
                        <details className="task-controls">
                          <summary>Manage</summary>
                          {!t.archived && (
                            <details>
                              <summary>Edit task</summary>
                              <TaskForm
                                spaceId={id}
                                milestones={milestones}
                                task={t}
                                onDone={refresh}
                              />
                            </details>
                          )}
                          <ActionForm
                            label={t.archived ? 'Restore task' : 'Archive task'}
                            onSubmit={async () => {
                              await post(`/spaces/${id}/tasks/${t.id}/archive`, {
                                archived: !t.archived,
                                expectedVersion: t.version,
                              });
                              refresh();
                            }}
                          >
                            {null}
                          </ActionForm>
                        </details>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
          {milestones.length > 0 && !filtered.length && (
            <p className="empty-state">No tasks in this view.</p>
          )}
        </div>
        <aside className="plan-side">
          <section className="side-panel">
            <h2>Practice activity</h2>
            <p className="muted">Submissions, not readiness scores.</p>
            {progress.error && <p role="alert">{progress.error}</p>}
            {progress.data?.members.map((m) => (
              <details className="member-progress" key={m.id}>
                <summary>
                  <span className="avatar small">{m.name.slice(0, 1)}</span>
                  <span>
                    {m.name}
                    {m.id === session?.user.id ? ' (you)' : ''}
                  </span>
                  <strong>
                    {m.submitted}/{progress.data?.totalTasks}
                  </strong>
                </summary>
                <progress
                  aria-label={`${m.name} submitted tasks`}
                  max={Math.max(1, progress.data?.totalTasks ?? 1)}
                  value={m.submitted}
                />
                {m.statuses.map((s) => (
                  <p key={s.taskId}>
                    {tasks.find((t) => t.id === s.taskId)?.title}: {s.status.replaceAll('_', ' ')}
                    {session?.user.role === 'admin' && (
                      <>
                        {' '}
                        <Link to={`/spaces/${id}/tasks/${s.taskId}?memberId=${m.id}`}>
                          Inspect answers
                        </Link>
                      </>
                    )}
                  </p>
                ))}
              </details>
            ))}
          </section>
          <ReferenceNotes spaceId={id} />
          {space.canManage && space.mode === 'shared' && !space.archived && <Invitations id={id} />}
          <details className="prep-card space-settings">
            <summary>Space settings</summary>
            {space.canManage && (
              <ActionForm
                label={space.archived ? 'Restore space' : 'Archive space'}
                onSubmit={async () => {
                  if (
                    !window.confirm(
                      space.archived
                        ? 'Restore this space?'
                        : 'Archive this space? Members keep read access.',
                    )
                  )
                    return;
                  await post(`/spaces/${id}/archive`, { archived: !space.archived });
                  refresh();
                }}
              >
                {null}
              </ActionForm>
            )}
            {space.canManage &&
              space.mode === 'shared' &&
              members
                .filter((m) => !m.owner)
                .map((m) => (
                  <ActionForm
                    key={m.id}
                    label={`Remove ${m.name}`}
                    onSubmit={async () => {
                      if (
                        !window.confirm(
                          `Remove ${m.name}? Their submission history will be retained.`,
                        )
                      )
                        return;
                      await post(`/spaces/${id}/members/${m.id}/remove`);
                      refresh();
                    }}
                  >
                    {null}
                  </ActionForm>
                ))}
            {space.ownerId !== session?.user.id &&
              members.some((m) => m.id === session?.user.id) && (
                <ActionForm
                  label="Leave space"
                  onSubmit={async () => {
                    if (!window.confirm('Leave this space? Your submissions stay in history.'))
                      return;
                    await post(`/spaces/${id}/leave`);
                    navigate('/dashboard');
                  }}
                >
                  {null}
                </ActionForm>
              )}
          </details>
        </aside>
      </div>
    </>
  );
}
