import { Skeleton } from '../../components/skeleton';
import { useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import {
  spaceListSchema,
  spaceSchema,
  spaceDetailSchema,
  progressSchema,
  type Space,
} from '@interview-trainer/contracts';
import { useAuth } from '../auth/auth-context';
import { post, useResource, ActionForm, Field, str, Pages } from './spaces-ui';
import { Icon, Modal, shortDate, todayIn } from './design-ui';
function NextSession({ space }: { space: Space }) {
  const { session } = useAuth();
  const detail = useResource(`/spaces/${space.id}`, spaceDetailSchema);
  const progress = useResource(`/spaces/${space.id}/progress`, progressSchema);
  const mine = progress.data?.members.find((m) => m.id === session?.user.id);
  const tasks =
    detail.data?.tasks
      .filter((t) => !t.archived)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)) ?? [];
  const remaining = mine
    ? tasks.filter((t) => !mine.statuses.some((s) => s.taskId === t.id && s.status === 'submitted'))
    : [];
  const draft = remaining.find((t) =>
    mine?.statuses.some((s) => s.taskId === t.id && s.status === 'draft'),
  );
  const next = draft ?? remaining[0];
  const today = todayIn(space.timezone);
  return (
    <section className="session-card" aria-label="Next session">
      <div className="session-copy">
        <span className="eyebrow">{draft ? 'PICK UP YOUR DRAFT' : 'NEXT SESSION'}</span>
        {detail.error || progress.error ? (
          <>
            <h2>Couldn’t load your plan.</h2>
            <button
              className="on-dark"
              onClick={() => {
                detail.reload();
                progress.reload();
              }}
            >
              Try again
            </button>
          </>
        ) : !detail.data || !progress.data ? (
          <p role="status">Finding your next task…</p>
        ) : next ? (
          <>
            <h2>{next.title}</h2>
            <p>{space.title}</p>
            <div className="session-meta">
              <span>
                <Icon name="clock" />
                {next.estimatedMinutes} min
              </span>
              <span>
                {next.scheduledDate < today
                  ? 'Earlier in your plan'
                  : next.scheduledDate === today
                    ? 'Planned for today'
                    : `Planned ${shortDate(next.scheduledDate)}`}
              </span>
            </div>
            <Link className="button on-dark" to={`/spaces/${space.id}/tasks/${next.id}`}>
              {draft ? 'Continue answer' : 'Start practice'}
            </Link>
          </>
        ) : (
          <>
            <h2>
              {tasks.length && mine
                ? 'Your planned tasks are submitted.'
                : tasks.length
                  ? 'Open your plan.'
                  : 'No tasks yet.'}
            </h2>
            <p>
              {tasks.length && mine
                ? 'Revisit a task or add your next challenge.'
                : tasks.length
                  ? 'Choose a question from your weekly plan.'
                  : 'Add a weekly milestone and your first task.'}
            </p>
            <Link className="button on-dark" to={`/spaces/${space.id}`}>
              Open weekly plan
            </Link>
          </>
        )}
      </div>
      <div className="session-progress">
        <span className="eyebrow">THIS SPACE</span>
        <strong>
          {mine?.submitted ?? '—'}
          <span> / {progress.data?.totalTasks ?? '—'}</span>
        </strong>
        <span>tasks submitted</span>
        <progress
          aria-label="Tasks submitted"
          max={Math.max(1, progress.data?.totalTasks ?? 1)}
          value={mine?.submitted ?? 0}
        />
        <small>{space.dailyMinutes} min daily plan</small>
      </div>
    </section>
  );
}
export function Dashboard() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [page, setPage] = useState(1);
  const [all, setAll] = useState(false);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const { data, error, reload } = useResource(
    `/spaces?page=${page}&scope=${all ? 'all' : 'mine'}`,
    spaceListSchema,
  );
  const activeSpaces = data?.spaces.filter((s) => !s.archived) ?? [];
  const focus = activeSpaces.find((s) => s.id === selected) ?? activeSpaces[0];
  const spaces =
    data?.spaces.filter(
      (s) =>
        (filter === 'all' || (filter === 'archived' ? s.archived : !s.archived)) &&
        `${s.title} ${s.goal}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  return (
    <>
      <header className="page-heading">
        <div>
          <span className="eyebrow">WORKSPACE</span>
          <h1>Your preparation</h1>
        </div>
        <button className="primary" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          New space
        </button>
      </header>
      {session?.user.role === 'admin' && (
        <label className="inline-label">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => {
              setAll(e.target.checked);
              setPage(1);
            }}
          />
          All users’ spaces (audited)
        </label>
      )}
      {focus && !all && <NextSession key={focus.id} space={focus} />}
      {error && (
        <p role="alert">
          {error} <button onClick={reload}>Retry</button>
        </p>
      )}
      {!data && !error && <Skeleton />}
      <section className="space-library">
        <div className="section-heading">
          <h2>Your spaces</h2>
          <label className="search-field">
            <span className="sr-only">Search spaces on this page</span>
            <input
              type="search"
              placeholder="Find a space…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        <div className="filter-bar" aria-label="Space filters">
          {['active', 'archived', 'all'].map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All spaces' : f[0]!.toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        {data && !data.spaces.length ? (
          <div className="empty-state">
            <Icon name="spaces" />
            <h2>No spaces yet</h2>
            <p>Create a space for your next interview.</p>
            <button className="primary" onClick={() => setCreating(true)}>
              Create your first space
            </button>
          </div>
        ) : data && !spaces.length ? (
          <div className="empty-state">
            <h3>No matching spaces</h3>
            <button
              onClick={() => {
                setSearch('');
                setFilter('all');
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="space-list">
            {spaces.map((s) => (
              <article className="space-list-row" key={s.id}>
                <div className="space-monogram" aria-hidden="true">
                  {s.title.slice(0, 2).toUpperCase()}
                </div>
                <div className="space-row-main">
                  <Link to={`/spaces/${s.id}`}>
                    <h3>{s.title}</h3>
                  </Link>
                  <p>{s.goal}</p>
                </div>
                <div className="space-row-meta">
                  <span className="tag">
                    {s.archived ? 'Archived' : s.mode === 'shared' ? 'Shared' : 'Personal'}
                  </span>
                  <small>{shortDate(s.targetDate)} target</small>
                </div>
                {!s.archived && !all && (
                  <button
                    className="quiet select-focus"
                    aria-label={`Focus on ${s.title}`}
                    aria-pressed={focus?.id === s.id}
                    onClick={() => setSelected(s.id)}
                  >
                    {focus?.id === s.id ? 'Selected' : 'Focus'}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
        {data && (data.hasMore || page > 1) && (
          <Pages page={page} hasMore={data.hasMore} setPage={setPage} />
        )}
      </section>
      <Modal open={creating} onClose={() => setCreating(false)} title="Create a preparation space">
        <ActionForm
          label="Create space"
          onSubmit={async (f) => {
            const s = spaceSchema.parse(
              await post('/spaces', {
                title: str(f, 'title'),
                goal: str(f, 'goal'),
                mode: str(f, 'mode'),
                targetDate: str(f, 'targetDate'),
                dailyMinutes: Number(f.get('dailyMinutes')),
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              }),
            );
            navigate(`/spaces/${s.id}`);
          }}
        >
          <Field name="title" label="Space name" maxLength={100} />
          <Field
            name="goal"
            label="What do you want to achieve?"
            type="textarea"
            maxLength={1500}
          />
          <div className="form-columns">
            <label>
              Mode
              <select name="mode" aria-label="Mode">
                <option value="personal">Personal</option>
                <option value="shared">Shared with friends</option>
              </select>
            </label>
            <Field name="dailyMinutes" label="Minutes per day" type="number" value={60} />
          </div>
          <Field name="targetDate" label="Target date" type="date" />
          <small>Timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
        </ActionForm>
      </Modal>
    </>
  );
}
