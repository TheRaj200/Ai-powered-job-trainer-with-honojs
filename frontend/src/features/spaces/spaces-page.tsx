import { useLocation } from 'react-router-dom';
import { AuthPage } from '../auth/auth-page';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Dashboard } from './dashboard';
import { SpaceView } from './space-view';
import { TaskWorkspace } from './task-workspace';
import { History, Join } from './history-join';
import { Icon } from './design-ui';
import './spaces.css';
export function SpacesPage() {
  const { session } = useAuth();
  const location = useLocation();
  const parts = location.pathname.split('/');
  const active = parts[1];
  return (
    <div className="prep-shell">
      <a className="skip-nav" href="#workspace">
        Skip to workspace
      </a>
      <aside className="prep-sidebar">
        <Link className="prep-brand" to="/dashboard">
          <span className="brand-mark" aria-hidden="true">
            it
          </span>
          <span>
            Interview
            <br />
            Trainer
          </span>
        </Link>
        <nav aria-label="Main navigation">
          <Link
            to="/dashboard"
            aria-current={active === 'dashboard' || active === 'spaces' ? 'page' : undefined}
          >
            <Icon name="spaces" />
            My spaces
          </Link>
          <Link to="/history" aria-current={active === 'history' ? 'page' : undefined}>
            <Icon name="history" />
            My history
          </Link>
          <Link to="/join" aria-current={active === 'join' ? 'page' : undefined}>
            <Icon name="join" />
            Join space
          </Link>
          {session?.user.role === 'admin' && (
            <Link to="/admin">
              <Icon name="admin" />
              Admin
            </Link>
          )}
        </nav>
        <Link className="prep-profile" to="/account" aria-label="Account">
          <span className="avatar">{session?.user.name.slice(0, 1).toUpperCase()}</span>
          <span>
            <strong>{session?.user.name}</strong>
            <small>Account settings</small>
          </span>
        </Link>
      </aside>
      <main id="workspace" className="prep-content" tabIndex={-1}>
        {active === 'account' ? (
          <AuthPage />
        ) : active === 'dashboard' ? (
          <Dashboard />
        ) : active === 'history' ? (
          <History />
        ) : active === 'join' ? (
          <Join key={location.search} />
        ) : parts[3] === 'tasks' ? (
          <TaskWorkspace
            key={location.pathname + location.search}
            id={parts[2]!}
            taskId={parts[4]!}
          />
        ) : (
          <SpaceView key={parts[2]} id={parts[2]!} />
        )}
      </main>
    </div>
  );
}
