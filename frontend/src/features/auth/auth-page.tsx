import { flushSync } from 'react-dom';
import { Skeleton } from '../../components/skeleton';
import { useNavigate, useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { useEffect, useState, type FormEvent } from 'react';
import type { Provider } from '@interview-trainer/contracts';
import { useAuth } from './auth-context';
import { safeDestination } from '../../app/route-guards';
import { ApiError } from '../../lib/api';
import { completeOnboarding, getProviders, logout, startAuth } from './auth.api';

const callbackMessages: Record<string, string> = {
  AUTH_DENIED: 'Sign-in was cancelled. Choose a provider to try again.',
  INVALID_OAUTH_STATE: 'This login link expired or was already used. Start again below.',
  SESSION_EXPIRED: 'Your session expired. Sign in again before linking an account.',
  ACCOUNT_ALREADY_LINKED:
    'That provider belongs to another account. Sign in with it separately or use another provider.',
  PROVIDER_ALREADY_LINKED:
    'Your account already has a different account from this provider linked.',
  PROVIDER_TIMEOUT: 'The sign-in provider took too long. Please try again.',
};
function ProviderIcon({ provider }: { provider: Provider }) {
  return provider === 'google' ? (
    <span className="google-icon" aria-hidden="true">
      G
    </span>
  ) : (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 .9a11.1 11.1 0 0 0-3.5 21.63c.55.1.76-.24.76-.54v-2.1c-3.1.67-3.75-1.31-3.75-1.31-.51-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.6 1.21 3.23.92.1-.72.39-1.21.71-1.49-2.48-.28-5.08-1.24-5.08-5.5 0-1.21.43-2.2 1.14-2.98-.11-.28-.49-1.41.11-2.94 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.56 0c2.12-1.44 3.05-1.14 3.05-1.14.6 1.53.22 2.66.11 2.94.71.78 1.14 1.77 1.14 2.98 0 4.27-2.6 5.22-5.09 5.49.4.35.76 1.03.76 2.08v3.07c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
    </svg>
  );
}
export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;
  const isLogin = path === '/' || path === '/login';
  const { session, refresh } = useAuth();
  const [providers, setProviders] = useState({ google: false, github: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [requestId, setRequestId] = useState('');
  const [name, setName] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const providerStatus = await getProviders();
        if (!active) return;
        setProviders(providerStatus);
        setName(session?.user.name ?? '');
        const params = new URLSearchParams(location.search);
        const callbackError = params.get('error');
        if (callbackError) {
          setError(
            callbackMessages[callbackError] ?? 'Sign-in could not be completed. Please try again.',
          );
          setRequestId(params.get('requestId') ?? '');
        }
      } catch (cause) {
        if (active) report(cause);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [reload, session?.user.id, location.search]);
  function report(cause: unknown) {
    setError(cause instanceof Error ? cause.message : 'Something went wrong. Please try again.');
    setRequestId(cause instanceof ApiError ? (cause.requestId ?? '') : '');
  }
  async function action(key: string, task: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    setRequestId('');
    try {
      await task();
    } catch (cause) {
      report(cause);
    } finally {
      setBusy(null);
    }
  }
  async function finishOnboarding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await action('onboarding', async () => {
      await completeOnboarding(name.trim());
      await refresh();
      navigate(safeDestination(new URLSearchParams(location.search).get('returnTo')));
    });
  }
  return (
    <div className={path === '/account' ? 'account-settings' : 'auth-layout'}>
      {path !== '/account' && (
        <aside className="story-panel">
          <Link className="brand" to="/">
            <span className="brand-mark">it</span> Interview Trainer
          </Link>
          <div className="story-content">
            <p className="eyebrow">A LITTLE PRACTICE. EVERY DAY.</p>
            <h1>
              Make your next
              <br />
              interview count.
            </h1>
            <p className="story-description">
              A place for your preparation, your progress, and the people learning alongside you.
            </p>
            <div className="practice-card">
              <span className="card-label">YOUR PREPARATION, CONNECTED</span>
              <div className="practice-line">
                <span>01</span>
                <div>
                  <strong>Bring your material</strong>
                  <p>Keep your learning in one place.</p>
                </div>
              </div>
              <div className="practice-line">
                <span>02</span>
                <div>
                  <strong>Build a daily rhythm</strong>
                  <p>Make space for focused practice.</p>
                </div>
              </div>
              <div className="practice-line">
                <span>03</span>
                <div>
                  <strong>See how you grow</strong>
                  <p>Learn from every attempt.</p>
                </div>
              </div>
            </div>
          </div>
          <p className="story-footer">Built for the work before the interview.</p>
        </aside>
      )}
      <section className="main-panel">
        <div className="auth-content">
          <span className="section-label">
            {isLogin
              ? 'LET’S GET STARTED'
              : path === '/onboarding'
                ? 'MAKE IT YOURS'
                : 'YOUR ACCOUNT'}
          </span>
          <h2>
            {isLogin
              ? 'Your next chapter starts here.'
              : path === '/onboarding'
                ? 'What should we call you?'
                : 'Account settings'}
          </h2>
          <p className="intro">
            {isLogin
              ? 'Sign in or create an account to begin. Pick the account you already use.'
              : path === '/onboarding'
                ? 'Choose the name your study partners will see.'
                : 'Manage how you sign in to Interview Trainer.'}
          </p>
          {error && (
            <div className="error-box" role="alert">
              <strong>Something needs your attention</strong>
              <p>{error}</p>
              {requestId && <small>Reference: {requestId}</small>}
              <button className="text-button" onClick={() => setReload((value) => value + 1)}>
                Try again
              </button>
            </div>
          )}
          {loading ? (
            <Skeleton label="Loading sign-in options" />
          ) : (
            <>
              {isLogin && (
                <>
                  <div className="provider-list">
                    {(['google', 'github'] as const).map((provider) => (
                      <button
                        className="provider-button"
                        disabled={busy !== null || !providers[provider]}
                        key={provider}
                        onClick={() => void action(provider, () => startAuth(provider))}
                      >
                        <ProviderIcon provider={provider} />
                        <span>
                          {busy === provider
                            ? 'Opening sign-in…'
                            : `Continue with ${provider === 'google' ? 'Google' : 'GitHub'}`}
                        </span>
                      </button>
                    ))}
                  </div>
                  {(!providers.google || !providers.github) && (
                    <p className="muted">Unavailable sign-in options are still being configured.</p>
                  )}
                  <p className="session-note">
                    No password to remember.
                    <br />
                    Your session lasts 3 days. Sign out at any time.
                  </p>
                  {session && (
                    <Link className="text-link" to="/account">
                      Return to your account
                    </Link>
                  )}
                </>
              )}
              {!isLogin &&
                session &&
                (path === '/onboarding' ? (
                  <form onSubmit={(event) => void finishOnboarding(event)}>
                    <label htmlFor="display-name">Display name</label>
                    <input
                      id="display-name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      maxLength={80}
                      autoComplete="nickname"
                    />
                    <button className="primary-button" disabled={busy !== null || !name.trim()}>
                      {busy ? 'Saving…' : 'Save and continue'}
                    </button>
                  </form>
                ) : (
                  <>
                    {session.user.providers.some(
                      (provider) => provider === new URLSearchParams(location.search).get('linked'),
                    ) && (
                      <p className="success-box" role="status">
                        Your sign-in provider is linked.
                      </p>
                    )}
                    {session.user.role === 'admin' && (
                      <p>
                        <Link className="text-link" to="/admin">
                          Open admin dashboard
                        </Link>
                      </p>
                    )}
                    <div className="account-card">
                      <h3>Connected accounts</h3>
                      {(['google', 'github'] as const).map((provider) => (
                        <div className="account-row" key={provider}>
                          <span>
                            <ProviderIcon provider={provider} />{' '}
                            {provider === 'google' ? 'Google' : 'GitHub'}
                          </span>
                          {session.user.providers.includes(provider) ? (
                            <span className="connected">Connected</span>
                          ) : (
                            <button
                              className="text-button"
                              disabled={busy !== null || !providers[provider]}
                              onClick={() => void action(provider, () => startAuth(provider, true))}
                            >
                              {busy === provider ? 'Opening…' : 'Connect'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <p className="muted">
                      User ID: {session.user.id}
                      <br />
                      Session ends {new Date(session.expiresAt).toLocaleString()}.
                    </p>
                    <div className="notice">
                      <Link to="/dashboard">Open your preparation dashboard</Link>
                    </div>
                    <button
                      className="secondary-button"
                      disabled={busy !== null}
                      onClick={() =>
                        void action('logout', async () => {
                          await logout();
                          flushSync(() => {
                            window.dispatchEvent(new Event('session-expired'));
                            void navigate('/login', { replace: true, flushSync: true });
                          });
                        })
                      }
                    >
                      {busy === 'logout' ? 'Signing out…' : 'Sign out'}
                    </button>
                  </>
                ))}
            </>
          )}
          <p className="privacy-note">
            Your Google or GitHub password stays with your provider.{' '}
            <Link to="/privacy">Platform admins can access your preparation data.</Link>
          </p>
        </div>
        <footer className="page-footer">
          Interview Trainer <span>One step closer.</span>
        </footer>
      </section>
    </div>
  );
}
