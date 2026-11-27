import { expect, test, type Page } from '@playwright/test';

// UI contract tests only. Provider and database behavior is covered separately;
// this fixture never runs in the shipped application.
async function apiFixture(page: Page, authenticated = false, onboarded = true) {
  await page.route('**/api/spaces?*', (r) =>
    r.fulfill({ json: { spaces: [], page: 1, hasMore: false } }),
  );
  let signedIn = authenticated;
  let complete = onboarded;
  let providers = ['google'];
  await page.route('**/api/auth/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path.endsWith('/providers')) return json({ google: true, github: true });
    if (path.endsWith('/me'))
      return signedIn
        ? json({
            user: {
              id: 'test-user',
              name: 'Raj',
              avatarUrl: null,
              onboardingCompleted: complete,
              providers,
            },
            expiresAt: '2030-01-01T00:00:00.000Z',
          })
        : json(
            {
              error: {
                code: 'SESSION_EXPIRED',
                message: 'Please sign in.',
                requestId: 'test-request',
              },
            },
            401,
          );
    if (path.endsWith('/logout')) {
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/onboarding')) {
      complete = true;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/github/link')) {
      providers = ['google', 'github'];
      return json({ url: 'http://localhost:5173/account?linked=github' });
    }
    if (path.endsWith('/start'))
      return json(
        {
          error: {
            code: 'PROVIDER_ERROR',
            message: 'Provider is temporarily unavailable.',
            requestId: 'test-request',
          },
        },
        502,
      );
    return json({}, 404);
  });
}
test('login is usable, responsive, and presents provider failures without losing retry', async ({
  page,
}, testInfo) => {
  await apiFixture(page);
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Your next chapter starts here.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('login.png'), fullPage: true });
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('alert')).toContainText('Provider is temporarily unavailable.');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
test('protected page sends an unauthenticated user to login', async ({ page }) => {
  await apiFixture(page);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled();
});
test('onboarding saves a name and opens preparation', async ({ page }) => {
  await apiFixture(page, true, false);
  await page.goto('/onboarding');
  await page.getByLabel('Display name').fill('Raj');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL('/dashboard');
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toBeVisible();
});
test('account linking updates the connected providers and logout clears the session', async ({
  page,
}) => {
  await apiFixture(page, true);
  await page.goto('/account');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Your sign-in provider is linked.');
  await expect(page.getByText('Connected', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});
test('cancelled OAuth shows a useful message', async ({ page }) => {
  await apiFixture(page);
  await page.goto('/login?error=AUTH_DENIED&requestId=test-request');
  await expect(page.getByRole('alert')).toContainText('Sign-in was cancelled.');
});

test('account navigation, browser history and cached spaces stay in the same document', async ({
  page,
}, info) => {
  await apiFixture(page, true);
  let spaceRequests = 0;
  await page.route('**/api/spaces?*', (r) => {
    spaceRequests++;
    return r.fulfill({ json: { spaces: [], page: 1, hasMore: false } });
  });
  await page.route('**/api/spaces/history?*', (r) =>
    r.fulfill({ json: { attempts: [], page: 1, hasMore: false } }),
  );
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading workspace' })).toHaveCount(0);
  // Development StrictMode can cancel an initial request; measure subsequent navigation.
  const initialSpaceRequests = spaceRequests;
  await page.evaluate(() => {
    document.documentElement.dataset.navigationSentinel = 'same-document';
  });
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  await expect(page.locator('.story-panel')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('account.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'My history' }).click();
  await expect(page.getByRole('heading', { name: 'Your submission history' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toBeVisible();
  expect(spaceRequests).toBe(initialSpaceRequests);
  expect(await page.evaluate(() => document.documentElement.dataset.navigationSentinel)).toBe(
    'same-document',
  );
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
});

test('slow page data shows a skeleton inside the persistent navigation', async ({ page }) => {
  await apiFixture(page, true);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/spaces?*', async (r) => {
    await gate;
    await r.fulfill({ json: { spaces: [], page: 1, hasMore: false } });
  });
  await page.goto('/dashboard');
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading workspace' })).toBeVisible();
  release();
  await expect(page.getByRole('status', { name: 'Loading workspace' })).toHaveCount(0);
});

test('session outage has a useful recovery screen and retries without a reload', async ({
  page,
}, info) => {
  await apiFixture(page, true);
  let fail = true;
  let calls = 0;
  await page.route('**/api/auth/me', async (r) => {
    if (!fail) return r.fallback();
    calls++;
    return r.fulfill({
      status: 503,
      json: { error: { code: 'UNAVAILABLE', message: 'Unavailable' } },
    });
  });
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Let’s get you back to your workspace.' }),
  ).toBeVisible();
  expect(calls).toBe(2);
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('connection-recovery.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => {
    document.documentElement.dataset.recovery = 'same-document';
  });
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.recovery)).toBe(
    'same-document',
  );
});

test('a transient session failure recovers automatically without the error screen', async ({
  page,
}) => {
  await apiFixture(page, true);
  let calls = 0;
  await page.route('**/api/auth/me', (r) =>
    ++calls === 1
      ? r.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Unavailable' } } })
      : r.fallback(),
  );
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Your preparation' })).toBeVisible();
  await expect(page.locator('.connection-card')).toHaveCount(0);
  expect(calls).toBe(2);
});

test('background session failures retain the current screen and recover on reconnect', async ({
  page,
}) => {
  await apiFixture(page, true);
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  let fail = true;
  await page.route('**/api/auth/me', (r) =>
    fail
      ? r.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Unavailable' } } })
      : r.fallback(),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: 'Retry connection' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  await expect(page.locator('.connection-card')).toHaveCount(0);
  fail = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.connection-banner')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
});
