import { test, expect, type Page } from '@playwright/test';
const userId = 'u'.repeat(43),
  spaceId = 's'.repeat(43),
  taskId = 't'.repeat(43),
  milestoneId = 'm'.repeat(43);
async function fixture(page: Page, conflict = false) {
  const space = {
    id: spaceId,
    ownerId: userId,
    title: 'Frontend prep',
    goal: 'Prepare React interviews',
    mode: 'shared',
    targetDate: '2030-02-01',
    dailyMinutes: 60,
    timezone: 'Asia/Calcutta',
    archived: false,
    createdAt: '2026-11-27T00:00:00Z',
    canManage: true,
  };
  const task = {
    id: taskId,
    milestoneId,
    title: 'State updates',
    prompt: 'Explain batching',
    objective: 'Understand rendering',
    rubric: 'Include an example',
    scheduledDate: '2030-01-02',
    estimatedMinutes: 20,
    version: 1,
    archived: false,
  };
  let created = false;
  const milestones: unknown[] = [];
  const tasks: unknown[] = [];
  let draft = { answer: '', revision: 0 };
  const attempts: unknown[] = [];
  let submitCount = 0;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const method = route.request().method();
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value });
    if (p.startsWith('/api/reviews/attempts/'))
      return json({
        status: 'unavailable',
        reason: 'provider_not_configured',
        provider: null,
        model: null,
        feedback: null,
        sources: [],
        canRetry: false,
      });
    if (p.endsWith('/references')) return json({ references: [], canManage: true });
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
    if (p === '/api/spaces' && method === 'GET')
      return json({ spaces: created ? [space] : [], page: 1, hasMore: false });
    if (p === '/api/spaces' && method === 'POST') {
      created = true;
      return json(space, 201);
    }
    if (p === `/api/spaces/${spaceId}`)
      return json({
        space,
        milestones,
        tasks,
        members: [{ id: userId, name: 'Raj', owner: true }],
      });
    if (p.endsWith('/progress')) return json({ totalTasks: tasks.length, members: [] });
    if (p.endsWith('/invitations')) return json({ invitations: [] });
    if (p.endsWith('/milestones')) {
      milestones.push({ id: milestoneId, ...route.request().postDataJSON() });
      return json(milestones[0], 201);
    }
    if (p.endsWith('/tasks')) {
      tasks.push(task);
      return json(task, 201);
    }
    if (p === `/api/spaces/${spaceId}/tasks/${taskId}`)
      return json({ task, draft, attempts, hasMore: false, memberId: userId });
    if (p.endsWith('/draft')) {
      if (conflict)
        return json(
          {
            error: {
              code: 'DRAFT_CONFLICT',
              message: 'A newer draft exists. Copy your text before reloading.',
              requestId: 'test',
            },
          },
          409,
        );
      draft = { answer: route.request().postDataJSON().answer, revision: draft.revision + 1 };
      return json(draft);
    }
    if (p.endsWith('/submit')) {
      submitCount++;
      attempts.push({
        id: 'a'.repeat(43),
        taskId,
        spaceId,
        spaceTitle: space.title,
        snapshot: task,
        version: 1,
        answer: route.request().postDataJSON().answer,
        reviewStatus: 'unavailable',
        createdAt: '2026-11-27T00:00:00Z',
      });
      draft = { answer: '', revision: 0 };
      return json(attempts[0], 201);
    }
    if (p.endsWith('/invitations/preview'))
      return json({
        title: space.title,
        goal: space.goal,
        creator: 'Raj',
        expiresAt: '2030-01-01T00:00:00Z',
      });
    if (p.endsWith('/invitations/join')) return json({ spaceId });
    return json({ error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'test' } }, 404);
  });
  return { submissions: () => submitCount };
}
test('create a space, weekly milestone and task, then save and submit an answer', async ({
  page,
}, info) => {
  const state = await fixture(page);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'New space', exact: true }).click();
  await page.getByLabel('Space name').fill('Frontend prep');
  await page.getByLabel('What do you want').fill('Prepare React interviews');
  await page.getByLabel('Mode', { exact: true }).selectOption('shared');
  await page.getByLabel('Target date').fill('2030-02-01');
  await page.getByRole('button', { name: 'Create space', exact: true }).click();
  await page.getByText('Add weekly milestone', { exact: true }).click();
  await page.getByLabel('Milestone title').fill('React foundations');
  await page.getByLabel('Week starts').fill('2030-01-01');
  await page.getByLabel('Week ends').fill('2030-01-07');
  await page.getByRole('button', { name: 'Add milestone', exact: true }).click();
  await page.getByText('Add a text task', { exact: true }).click();
  await page.getByLabel('Task title').fill('State updates');
  await page.getByLabel('Question / instructions').fill('Explain batching');
  await page.getByLabel('Learning objective').fill('Understand rendering');
  await page.getByLabel('What should a good answer').fill('Include an example');
  await page.getByLabel('Suggested practice date').fill('2030-01-02');
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await page.getByRole('link', { name: 'State updates', exact: true }).click();
  await page
    .getByLabel('Your answer', { exact: true })
    .fill('React batches updates to avoid unnecessary renders.');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue(
    'React batches updates to avoid unnecessary renders.',
  );
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved.');
  await page.reload();
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue(
    'React batches updates to avoid unnecessary renders.',
  );
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Answer submitted.');
  expect(state.submissions()).toBe(1);
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue('');
  await page.getByText(/State updates · version 1/).click();
  await expect(page.getByText('AI review unavailable.', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('task-workspace.png'), fullPage: true });
});
test('draft conflicts preserve the answer for recovery', async ({ page }) => {
  await fixture(page, true);
  await page.goto(`/spaces/${spaceId}/tasks/${taskId}`);
  await page.getByLabel('Your answer', { exact: true }).fill('Keep this answer');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('A newer draft exists');
  await expect(page.getByLabel('Your answer', { exact: true })).toHaveValue('Keep this answer');
});
test('invitation is previewed before joining', async ({ page }) => {
  await fixture(page);
  await page.goto(`/join?code=${'i'.repeat(43)}`);
  await page.getByRole('button', { name: 'Preview invitation' }).click();
  await expect(page.getByRole('heading', { name: 'Frontend prep' })).toBeVisible();
  await page.getByRole('button', { name: 'Join space', exact: true }).click();
  await expect(page).toHaveURL(`/spaces/${spaceId}`);
});

test('review retry progresses to feedback with visible evidence and retrieved context', async ({
  page,
}, info) => {
  await fixture(page);
  let retried = false;
  let polls = 0;
  await page.route('**/api/reviews/attempts/**', async (route) => {
    if (route.request().method() === 'POST') {
      retried = true;
      return route.fulfill({ status: 204 });
    }
    const completed = retried && ++polls > 1;
    return route.fulfill({
      json: {
        status: completed ? 'completed' : retried ? 'queued' : 'failed',
        reason: retried ? null : 'PROVIDER_RATE_LIMIT',
        provider: 'inception',
        model: 'mercury-3',
        canRetry: !retried,
        feedback: completed
          ? {
              summary: 'You identified batching correctly.',
              strengths: [{ point: 'Names the mechanism', evidence: 'batching' }],
              issues: [
                {
                  issue: 'Missing an example',
                  evidence: '',
                  suggestion: 'Show two state updates in one event.',
                  sourceIds: ['note:test:0'],
                },
              ],
              nextSteps: ['Add a short code example.'],
              uncertainty: 'No code was executed.',
            }
          : null,
        sources: completed
          ? [
              {
                id: 'note:test:0',
                kind: 'reference',
                title: 'React notes',
                text: 'React batches state updates.',
              },
            ]
          : [],
      },
    });
  });
  await page.goto(`/spaces/${spaceId}/tasks/${taskId}`);
  await page.getByLabel('Your answer', { exact: true }).fill('React uses batching.');
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await page.getByText(/State updates · version 1/).click();
  await page.getByRole('button', { name: 'Request AI review' }).click();
  await expect(page.getByText('Review queued.')).toBeVisible();
  await expect(page.getByText('You identified batching correctly.')).toBeVisible({
    timeout: 10000,
  });
  await page.getByText('Retrieved context (1)', { exact: true }).click();
  await expect(page.getByText('React batches state updates.', { exact: true })).toBeVisible();
  await expect(page.getByText('inception · mercury-3')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('ai-feedback.png'), fullPage: true });
});
test('creator can add a reference note and remove it from future retrieval', async ({ page }) => {
  await fixture(page);
  const notes: { id: string; title: string; text: string; createdAt: string }[] = [];
  await page.route('**/api/reviews/spaces/**', async (route) => {
    if (route.request().method() === 'POST') {
      if (route.request().url().endsWith('/remove')) notes.length = 0;
      else
        notes.push({
          id: 'n'.repeat(43),
          ...route.request().postDataJSON(),
          createdAt: '2026-11-27T00:00:00Z',
        });
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { references: notes, canManage: true } });
  });
  await page.goto(`/spaces/${spaceId}`);
  await page.getByText('Reference notes for AI reviews', { exact: true }).click();
  await page.getByLabel('Reference title').fill('React batching');
  await page.getByLabel('Reference text', { exact: true }).fill('React batches state updates.');
  await page.getByRole('button', { name: 'Add reference' }).click();
  await page.getByText('React batching', { exact: true }).click();
  await expect(page.getByText('React batches state updates.', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Remove reference' }).click();
  await expect(page.getByText('React batching', { exact: true })).toHaveCount(0);
});
