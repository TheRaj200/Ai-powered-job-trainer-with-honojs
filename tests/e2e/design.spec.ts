import { test, expect, type Page } from '@playwright/test';
const userId = 'u'.repeat(43),
  spaceId = 's'.repeat(43),
  secondId = 'b'.repeat(43),
  archivedId = 'r'.repeat(43),
  milestoneId = 'm'.repeat(43),
  taskId = 't'.repeat(43);
const today = new Date().toISOString().slice(0, 10);
async function fixture(page: Page) {
  const common = {
    ownerId: userId,
    goal: 'Build clear, confident explanations.',
    mode: 'shared',
    targetDate: '2030-02-01',
    dailyMinutes: 45,
    timezone: 'UTC',
    archived: false,
    createdAt: '2026-11-01T00:00:00Z',
    canManage: true,
  };
  const spaces = [
    { ...common, id: spaceId, title: 'Frontend interviews' },
    { ...common, id: secondId, title: 'System design', mode: 'personal' },
    { ...common, id: archivedId, title: 'JavaScript fundamentals', archived: true },
  ];
  const task = {
    id: taskId,
    milestoneId,
    title: 'Explain React reconciliation',
    prompt: 'How does React decide which parts of the DOM to update?',
    objective: 'Explain identity and rendering.',
    rubric: 'Cover element types, keys and state preservation.',
    estimatedMinutes: 20,
    scheduledDate: today,
    version: 1,
    archived: false,
  };
  const tasks = [
    { ...task, id: 'a'.repeat(43), title: 'Closures and scope' },
    task,
    { ...task, id: 'c'.repeat(43), title: 'Design a reusable hook', scheduledDate: '2030-01-01' },
  ];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (p === '/api/auth/me')
      return json({
        user: {
          id: userId,
          name: 'Raj',
          avatarUrl: null,
          onboardingCompleted: true,
          providers: ['google'],
          role: 'user',
        },
        expiresAt: '2030-01-01T00:00:00Z',
      });
    if (p === '/api/spaces') return json({ spaces, page: 1, hasMore: false });
    if (p === `/api/spaces/${spaceId}` || p === `/api/spaces/${secondId}`) {
      const secondary = p.endsWith(secondId);
      return json({
        space: spaces[secondary ? 1 : 0],
        milestones: [
          { id: milestoneId, title: 'Rendering & state', startDate: today, endDate: today },
        ],
        tasks: secondary ? [{ ...task, title: 'Design an LRU cache' }] : tasks,
        members: [
          { id: userId, name: 'Raj', owner: true },
          { id: 'f'.repeat(43), name: 'Ananya', owner: false },
        ],
      });
    }
    if (p.endsWith('/progress'))
      return json({
        totalTasks: p.includes(secondId) ? 1 : 3,
        members: [
          {
            id: userId,
            name: 'Raj',
            submitted: p.includes(secondId) ? 0 : 1,
            drafts: 1,
            statuses: tasks.map((t, i) => ({
              taskId: t.id,
              status: i === 0 ? 'submitted' : i === 1 ? 'draft' : 'not_started',
            })),
          },
          { id: 'f'.repeat(43), name: 'Ananya', submitted: 0, drafts: 0, statuses: [] },
        ],
      });
    if (p === `/api/spaces/${spaceId}/tasks/${taskId}`)
      return json({
        task,
        draft: { answer: 'React compares element types and keys.', revision: 1 },
        attempts: [],
        hasMore: false,
        memberId: userId,
      });
    return json({ invitations: [], references: [], canManage: true });
  });
}
test('dashboard shows a real draft, filters spaces, switches focus and closes its dialog by keyboard', async ({
  page,
}, info) => {
  await fixture(page);
  await page.goto('/dashboard');
  const session = page.getByRole('region', { name: 'Next session' });
  await expect(
    session.getByRole('heading', { name: 'Explain React reconciliation' }),
  ).toBeVisible();
  await expect(session.getByRole('link', { name: 'Continue answer' })).toHaveAttribute(
    'href',
    `/spaces/${spaceId}/tasks/${taskId}`,
  );
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });
  await page.getByRole('button', { name: 'Focus on System design' }).click();
  await expect(session.getByRole('heading', { name: 'Design an LRU cache' })).toBeVisible();
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'JavaScript fundamentals', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Frontend interviews', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'All spaces', exact: true }).click();
  await page.getByRole('searchbox').fill('System');
  await expect(page.getByRole('link', { name: 'System design', exact: true })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'JavaScript fundamentals', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'New space', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('weekly plan filters real task statuses and focus mode retains the answer', async ({
  page,
}, info) => {
  await fixture(page);
  await page.goto(`/spaces/${spaceId}`);
  await expect(page.getByRole('progressbar', { name: 'Your submitted tasks' })).toHaveAttribute(
    'value',
    '1',
  );
  await page.screenshot({ path: info.outputPath('weekly-plan.png'), fullPage: true });
  await page.getByRole('button', { name: 'Submitted', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Closures and scope' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explain React reconciliation' })).toHaveCount(0);
  await page.getByRole('button', { name: 'To do', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Closures and scope' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Explain React reconciliation' }).click();
  await page.getByLabel('Your answer', { exact: true }).fill('Keep my explanation while focusing.');
  await page.getByRole('button', { name: 'Focus mode', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).not.toBeVisible();
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue(
    'Keep my explanation while focusing.',
  );
  await page.getByRole('button', { name: 'Exit focus mode' }).click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('practice.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('unsaved answers block internal navigation until the learner confirms', async ({ page }) => {
  await fixture(page);
  await page.goto(`/spaces/${spaceId}`);
  await page.getByRole('link', { name: 'Explain React reconciliation' }).click();
  await page.getByLabel('Your answer', { exact: true }).fill('Unsaved explanation');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Back to weekly plan' }).click();
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue('Unsaved explanation');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('link', { name: 'Back to weekly plan' }).click();
  await expect(page).toHaveURL(`/spaces/${spaceId}`);
});

test('material intake, saved goal, generated preview and activation form a complete flow', async ({
  page,
}, info) => {
  await fixture(page);
  const state: import('@interview-trainer/contracts').RoadmapState = {
    revision: 0,
    materials: [],
    intake: null,
    plan: null,
    status: 'idle',
    error: null,
    provider: null,
    model: null,
    activePlanId: null,
  };
  await page.route('**/api/roadmaps/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (path.endsWith('/materials'))
        state.materials.push({
          ...body.material,
          id: 'n'.repeat(43),
          createdAt: new Date().toISOString(),
        });
      if (path.endsWith('/draft')) {
        state.intake = body.intake;
        state.plan = body.plan;
        state.status = state.plan ? 'ready' : 'idle';
      }
      if (path.endsWith('/generate')) {
        state.provider = 'inception';
        state.model = 'mercury-3';
        state.status = 'ready';
        state.plan = {
          summary: 'Practice React rendering using your notes.',
          gaps: ['Coding execution is outside this text plan.'],
          weeks: [
            {
              title: 'React foundations',
              startDate: state.intake!.startDate,
              endDate: state.intake!.startDate,
              tasks: [
                {
                  title: 'Explain batching',
                  prompt: 'Explain automatic batching with an example.',
                  objective: 'Understand scheduling',
                  rubric: 'Explain renders and updates',
                  estimatedMinutes: 20,
                  scheduledDate: state.intake!.startDate,
                  origin: 'material',
                  sourceIds: ['n'.repeat(43)],
                  reason: 'Uses your React notes',
                },
              ],
            },
          ],
        };
      }
      if (path.endsWith('/activate')) {
        state.status = 'active';
        state.activePlanId = 'p'.repeat(43);
      }
      state.revision++;
    }
    await route.fulfill({ json: state });
  });
  await page.goto(`/spaces/${spaceId}`);
  await page.getByText('Materials & AI roadmap', { exact: true }).click();
  await page.getByLabel('Source title').fill('React notes');
  await page.getByLabel('Original text', { exact: true }).fill('React batches state updates.');
  await page.getByRole('button', { name: 'Add material', exact: true }).click();
  await page.getByLabel('Target role').fill('Frontend engineer');
  await page.getByLabel('Current skills and weak areas').fill('JavaScript; weak in rendering');
  await page.getByLabel('Topics to cover').fill('React state and rendering');
  await page.getByRole('button', { name: 'Save goal & draft' }).click();
  await page.getByRole('button', { name: '3. Review plan' }).click();
  await page.getByRole('button', { name: 'Generate roadmap', exact: true }).click();
  await expect(page.getByText('Practice React rendering using your notes.')).toBeVisible();
  await page.getByText('Explain batching · 20 min · From your material', { exact: true }).click();
  await page
    .getByLabel('Question', { exact: true })
    .fill('Explain batching in React 18 with an example.');
  await expect(page.getByRole('button', { name: 'Activate plan', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Save plan changes' }).click();
  await expect(page.getByRole('button', { name: 'Activate plan', exact: true })).toBeEnabled();
  await page.screenshot({ path: info.outputPath('roadmap-preview.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Activate plan', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Plan activated.');
});

test('milestone form catches invalid weeks locally and displays server validation details', async ({
  page,
}) => {
  await fixture(page);
  let writes = 0;
  await page.route('**/api/spaces/*/milestones', (r) => {
    writes++;
    return r.fulfill({
      status: 400,
      json: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please check the supplied information.',
          requestId: 'validation-test',
          fields: [{ path: 'title', message: 'Use a different weekly title.' }],
        },
      },
    });
  });
  await page.goto(`/spaces/${spaceId}`);
  await page.getByText('Add weekly milestone', { exact: true }).click();
  await page.getByLabel('Milestone title', { exact: true }).fill('Rendering');
  await page.getByLabel('Week starts').fill('2030-01-01');
  await page.getByLabel('Week ends').fill('2030-01-08');
  await page.getByRole('button', { name: 'Add milestone', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('one to seven days');
  expect(writes).toBe(0);
  await page.getByLabel('Week ends').fill('2029-12-31');
  await page.getByRole('button', { name: 'Add milestone', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('one to seven days');
  expect(writes).toBe(0);
  await page.getByLabel('Week ends').fill('2030-01-07');
  await page.getByRole('button', { name: 'Add milestone', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Use a different weekly title.');
  expect(writes).toBe(1);
  await expect(page.getByLabel('Milestone title', { exact: true })).toHaveValue('Rendering');
});
