import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import type { AdminDetail, AdminUser, AuditEntry } from '@interview-trainer/contracts';
import { getAudit, getUser, getUsers, updateUser, userAction } from './admin.api';
import { ApiError } from '../../lib/api';
import { useAuth } from '../auth/auth-context';

export function AdminPage() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { session, refresh } = useAuth();
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<AdminDetail | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<'update' | 'delete' | 'revoke-sessions' | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (confirm) dialogRef.current?.showModal();
  }, [confirm]);
  function report(cause: unknown) {
    if (cause instanceof ApiError && cause.status === 403) {
      setSelected(null);
      setUsers([]);
      setEntries([]);
      void refresh();
    }
    setError(cause instanceof Error ? cause.message : 'Request failed. Please try again.');
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        if (tab === 'users') {
          const result = await getUsers(page);
          if (active) {
            setUsers(result.users);
            setHasMore(result.hasMore);
          }
        } else {
          const result = await getAudit(page);
          if (active) {
            setEntries(result.entries);
            setHasMore(result.hasMore);
          }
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
  }, [tab, page, revision]);
  async function inspect(id: string) {
    setBusy(true);
    setSelected(null);
    setError('');
    try {
      const detail = await getUser(id);
      setSelected(detail);
      setName(detail.user.name);
      setRole(detail.user.role);
      setStatus(detail.user.status === 'disabled' ? 'disabled' : 'active');
      setReason('');
    } catch (cause) {
      report(cause);
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!selected || !confirm) return;
    setBusy(true);
    setError('');
    try {
      if (confirm === 'update') await updateUser(selected.user.id, { name, role, status, reason });
      else await userAction(selected.user.id, confirm, reason);
      const isSelf = selected.user.id === session?.user.id;
      setConfirm(null);
      setSelected(null);
      setRevision((value) => value + 1);
      if (isSelf) await refresh();
    } catch (cause) {
      setConfirm(null);
      report(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="admin-layout">
      <header className="admin-header">
        <div>
          <p className="section-label">PLATFORM ADMINISTRATION</p>
          <h1>Admin dashboard</h1>
        </div>
        <Link to="/account">My account</Link>
      </header>
      <p>
        Manage user access and review administrative activity. Access to private account information
        is audited.
      </p>
      <nav className="admin-tabs" aria-label="Admin sections">
        <button
          disabled={busy}
          aria-pressed={tab === 'users'}
          onClick={() => {
            setTab('users');
            setPage(1);
            setSelected(null);
          }}
        >
          Users
        </button>
        <button
          disabled={busy}
          aria-pressed={tab === 'audit'}
          onClick={() => {
            setTab('audit');
            setPage(1);
            setSelected(null);
          }}
        >
          Audit log
        </button>
      </nav>
      {error && (
        <div className="error-box" role="alert">
          {error}
          <button className="text-button" onClick={() => setRevision((v) => v + 1)}>
            Retry
          </button>
        </div>
      )}
      {loading ? (
        <p role="status">Loading…</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <caption className="sr-only">
                {tab === 'users' ? 'Platform users' : 'Administrative activity'}
              </caption>
              {tab === 'users' ? (
                <>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Last login</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td>{user.name}</td>
                        <td>{user.role}</td>
                        <td>{user.status}</td>
                        <td>
                          {user.lastLoginAt
                            ? new Date(user.lastLoginAt).toLocaleString()
                            : 'Not recorded'}
                        </td>
                        <td>
                          <button
                            disabled={busy}
                            onClick={() => void inspect(user.id)}
                            aria-label={`View ${user.name}`}
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </>
              ) : (
                <>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>Target / reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{new Date(entry.createdAt).toLocaleString()}</td>
                        <td>
                          {entry.action}
                          <details>
                            <summary>Change details</summary>
                            <pre>
                              {JSON.stringify(
                                {
                                  before: entry.before,
                                  after: entry.after,
                                  requestId: entry.requestId,
                                },
                                null,
                                2,
                              )}
                            </pre>
                          </details>
                        </td>
                        <td className="identifier">{entry.actorId}</td>
                        <td className="identifier">
                          {entry.targetId ?? '—'}
                          <p>{entry.reason}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
          {(tab === 'users' ? users.length : entries.length) === 0 && <p>No records found.</p>}
          <div className="pagination">
            <button disabled={page === 1 || busy} onClick={() => setPage((v) => v - 1)}>
              Previous
            </button>
            <span>Page {page}</span>
            <button disabled={!hasMore || busy} onClick={() => setPage((v) => v + 1)}>
              Next
            </button>
          </div>
        </>
      )}
      {selected && (
        <section className="admin-detail" aria-label="User details">
          <div className="admin-header">
            <h2>{selected.user.name}</h2>
            <button disabled={busy} onClick={() => setSelected(null)}>
              Close details
            </button>
          </div>
          <p className="identifier">User ID: {selected.user.id}</p>
          <p>Active sessions: {selected.activeSessions}</p>
          {selected.identities.map((identity) => (
            <p key={identity.provider}>
              {identity.provider}: {identity.email ?? 'No email available'}{' '}
              {identity.emailVerified ? '(verified)' : ''}
            </p>
          ))}
          {selected.user.status === 'deleted' ? (
            <p>This account is deleted. Sign-in and restoration are blocked.</p>
          ) : (
            <>
              <div className="admin-fields">
                <label>
                  Display name
                  <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                </label>
                <label>
                  Platform role
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'user' | 'admin')}
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <label>
                  Account status
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'disabled')}
                  >
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </label>
              </div>
              <label>
                Reason for this action
                <textarea
                  value={reason}
                  minLength={3}
                  maxLength={300}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why this change is needed"
                />
              </label>
              <div className="admin-actions">
                <button
                  disabled={busy || reason.trim().length < 3 || !name.trim()}
                  onClick={() => setConfirm('update')}
                >
                  Save changes
                </button>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => setConfirm('revoke-sessions')}
                >
                  Revoke all sessions
                </button>
                <button
                  className="danger-button"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => setConfirm('delete')}
                >
                  Delete account
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {confirm && selected && (
        <dialog
          ref={dialogRef}
          className="confirmation"
          aria-labelledby="confirm-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setConfirm(null);
          }}
        >
          <h2 id="confirm-title">
            Confirm{' '}
            {confirm === 'update'
              ? 'changes'
              : confirm === 'delete'
                ? 'account deletion'
                : 'session revocation'}
          </h2>
          <p>
            Target: <strong>{selected.user.name}</strong>
          </p>
          <p>
            {confirm === 'delete'
              ? 'This disables sign-in permanently and removes profile details. An identity tombstone and audit history remain; this is not a full data purge.'
              : confirm === 'update'
                ? `Role: ${role}. Status: ${status}. Role changes and disabling revoke all sessions.`
                : 'This signs the user out on all devices.'}
          </p>
          <p>Reason: {reason}</p>
          <div className="admin-actions">
            <button autoFocus disabled={busy} onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button disabled={busy} onClick={() => void apply()}>
              {busy ? 'Applying…' : 'Confirm action'}
            </button>
          </div>
        </dialog>
      )}
    </main>
  );
}
