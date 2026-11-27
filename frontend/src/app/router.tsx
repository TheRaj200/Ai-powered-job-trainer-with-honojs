import { ScrollRestoration, useLocation } from 'react-router-dom';
import { Skeleton } from '../components/skeleton';
import { Link } from 'react-router-dom';
import { AuthProvider } from '../features/auth/auth-context';
import { AuthPage } from '../features/auth/auth-page';
import { lazy, Suspense } from 'react';
import { RouteGuard } from './route-guards';
const SpacesPage = lazy(() =>
  import('../features/spaces/spaces-page').then((m) => ({ default: m.SpacesPage })),
);
const AdminPage = lazy(() =>
  import('../features/admin/admin-page').then((module) => ({ default: module.AdminPage })),
);

export function AppRouter() {
  return (
    <AuthProvider>
      <RouteContent />
      <ScrollRestoration />
    </AuthProvider>
  );
}
function RouteContent() {
  const path = useLocation().pathname;
  if (path === '/privacy')
    return (
      <main className="fallback">
        <h1>Who can access your data</h1>
        <p>
          Platform administrators can access account information and private preparation content,
          including answers, code submissions, AI feedback, materials, recordings, and progress when
          those features are available. Administrators can manage users and content. Administrative
          access and changes are recorded in an audit log.
        </p>
        <p>
          Space creators and members have separate permissions; becoming a space creator does not
          grant platform administrator access. Provider credentials and session tokens are never
          shown in the admin dashboard.
        </p>
        <p>
          When AI reviews are enabled, submitted answers, task instructions and relevant reference
          notes or your own prior attempts are sent to the configured AI provider (Inception, Google
          Gemini or OpenAI). Provider data handling depends on the account and plan. Other learners’
          private answers are excluded from your review context.
        </p>
        <Link to="/">Return to Interview Trainer</Link>
      </main>
    );
  const preparation =
    ['/dashboard', '/history', '/join', '/account'].includes(path) ||
    /^\/spaces\/[A-Za-z0-9_-]{43}(\/tasks\/[A-Za-z0-9_-]{43})?$/.test(path);
  if (!preparation && !['/', '/login', '/onboarding', '/account', '/admin'].includes(path))
    return (
      <main className="fallback">
        <h1>Page not found</h1>
        <p>This page does not exist.</p>
        <Link to="/">Back to Interview Trainer</Link>
      </main>
    );
  return (
    <>
      <RouteGuard
        access={
          path === '/admin' ? 'admin' : path === '/' || path === '/login' ? 'guest' : 'private'
        }
      >
        {preparation ? (
          <Suspense fallback={<Skeleton />}>
            <SpacesPage />
          </Suspense>
        ) : path === '/admin' ? (
          <Suspense fallback={<Skeleton />}>
            <AdminPage />
          </Suspense>
        ) : (
          <AuthPage />
        )}
      </RouteGuard>
    </>
  );
}
