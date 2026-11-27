import { test, expect, type Page } from '@playwright/test';
const userId = 'a'.repeat(43);
const targetId = 'b'.repeat(43);
const currentUser = {
  id: userId,
  name: 'Admin',
  avatarUrl: null,
  onboardingCompleted: true,
  providers: ['google'],
  role: 'admin',
};
const target = {
  ...currentUser,
  id: targetId,
  name: 'Learner',
  role: 'user',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
};
async function fixture(page: Page, role = 'admin') {
  let mutations = 0;
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value });
    if (path === '/api/auth/me')
      return json({
        user: { ...currentUser, role },
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
    if (path === '/api/admin/users') return json({ users: [target], page: 1, hasMore: false });
    if (path === `/api/admin/users/${targetId}`)
      return json({
        user: target,
        identities: [{ provider: 'google', email: 'learner@example.com', emailVerified: true }],
        activeSessions: 2,
      });
    if (path === `/api/admin/users/${targetId}/update`) {
      mutations++;
      return route.fulfill({ status: 204 });
    }
    if (path === `/api/admin/users/${targetId}/delete`)
      return json(
        {
          error: {
            code: 'LAST_ADMIN',
            message: 'At least one active administrator must remain.',
            requestId: 'test',
          },
        },
        409,
      );
    if (path === '/api/admin/audit')
      return json({
        entries: [
          {
            id: 'entry',
            actorId: userId,
            action: 'user.update',
            targetId,
            requestId: 'test',
            createdAt: '2026-01-01T00:00:00.000Z',
            reason: 'Access review',
            before: { role: 'user' },
            after: { role: 'admin' },
          },
        ],
        page: 1,
        hasMore: false,
      });
    return json({ google: true, github: true });
  });
  return () => mutations;
}
test('ordinary users never render the admin screen or call admin APIs', async ({ page }) => {
  await fixture(page, 'user');
  let adminRequests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/admin')) adminRequests++;
  });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  expect(adminRequests).toBe(0);
});
test('admin changes require a reason and confirmation; audit log is usable', async ({
  page,
}, testInfo) => {
  const mutationCount = await fixture(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'View Learner' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByLabel('Platform role').selectOption('admin');
  await page.getByLabel('Reason for this action').fill('Support access approved');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(mutationCount()).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: 'Confirm action' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(mutationCount()).toBe(1);
  await page.getByRole('button', { name: 'Audit log', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Access review', exact: false })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('admin.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('server rejection keeps the account unchanged and shows a useful error', async ({ page }) => {
  await fixture(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'View Learner' }).click();
  await page.getByLabel('Reason for this action').fill('Deletion review');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm action' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'At least one active administrator must remain.',
  );
  await expect(page.getByRole('region', { name: 'User details' })).toBeVisible();
});
test('unknown page shows 404 without an authentication redirect', async ({ page }) => {
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveURL('/does-not-exist');
});
test('private content stays hidden while the session check is pending', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/auth/me', async (route) => {
    await gate;
    await route.fulfill({
      status: 401,
      json: { error: { code: 'SESSION_EXPIRED', message: 'Please sign in', requestId: 'test' } },
    });
  });
  await page.goto('/admin');
  await expect(page.getByRole('status', { name: 'Checking your session' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Admin dashboard' })).toHaveCount(0);
  release();
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin/);
});
