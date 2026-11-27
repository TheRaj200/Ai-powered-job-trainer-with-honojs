import { Navigate, useLocation } from 'react-router-dom';
import { Skeleton } from '../components/skeleton';
import { Link } from 'react-router-dom';
import { type ReactNode } from 'react';
import { useAuth } from '../features/auth/auth-context';

export function safeDestination(value: string | null) {
  try {
    const url = new URL(value ?? '/dashboard', window.location.origin);
    if (
      url.origin === window.location.origin &&
      (['/dashboard', '/account', '/join', '/admin', '/history'].includes(url.pathname) ||
        /^\/spaces\/[A-Za-z0-9_-]{43}(\/tasks\/[A-Za-z0-9_-]{43})?$/.test(url.pathname))
    )
      return url.pathname + url.search;
  } catch {
    /* Use the default destination for malformed URLs. */
  }
  return '/dashboard';
}
function Redirect({ to }: { to: string }) {
  return <Navigate to={to} replace />;
}
export function RouteGuard({
  access,
  children,
}: {
  access: 'guest' | 'private' | 'admin';
  children: ReactNode;
}) {
  const location = useLocation();
  const { session, loading, checking, error, refresh } = useAuth();
  if (loading) return <Skeleton label="Checking your session" />;
  if (error && !session)
    return (
      <main className="connection-page">
        <div className="connection-brand">
          <span aria-hidden="true">it</span> Interview Trainer
        </div>
        <section
          className="connection-card"
          aria-labelledby="connection-title"
          aria-busy={checking}
        >
          <p className="connection-label">CONNECTION INTERRUPTED</p>
          <h1 id="connection-title">Let’s get you back to your workspace.</h1>
          <p role="alert">{error}</p>
          <p className="connection-hint">
            Your workspace will open here once we can verify your session.
          </p>
          <button className="primary-button" disabled={checking} onClick={() => void refresh()}>
            {checking ? 'Reconnecting…' : 'Try again'}
          </button>
          <Link to="/privacy">How your data is protected</Link>
        </section>
      </main>
    );
  const path = location.pathname;
  if (access !== 'guest' && !session)
    return (
      <Redirect
        to={`/login?returnTo=${encodeURIComponent(safeDestination(path === '/onboarding' ? new URLSearchParams(location.search).get('returnTo') : path + location.search))}`}
      />
    );
  if (access === 'guest' && session && !new URLSearchParams(location.search).has('error')) {
    const next = safeDestination(new URLSearchParams(location.search).get('returnTo'));
    return (
      <Redirect
        to={
          session.user.onboardingCompleted
            ? next
            : `/onboarding?returnTo=${encodeURIComponent(next)}`
        }
      />
    );
  }
  if (access === 'admin' && session?.user.role !== 'admin')
    return (
      <main className="fallback">
        <h1>Access denied</h1>
        <p>You need administrator access to view this page.</p>
        <Link to="/dashboard">Return to your dashboard</Link>
      </main>
    );
  if (session && !session.user.onboardingCompleted && access !== 'guest' && path !== '/onboarding')
    return (
      <Redirect
        to={`/onboarding?returnTo=${encodeURIComponent(safeDestination(path + location.search))}`}
      />
    );
  return (
    <>
      {session && error && (
        <div className="connection-banner" role="status">
          <span>{error} Your current screen is still available.</span>
          <button disabled={checking} onClick={() => void refresh()}>
            {checking ? 'Reconnecting…' : 'Retry connection'}
          </button>
        </div>
      )}
      {children}
    </>
  );
}
